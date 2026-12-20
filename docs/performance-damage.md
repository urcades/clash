# Measuring the work behind queued shots

**The 50 ms target is still out of reach during chain reactions.** In three local Shellshock fights with a nearby fighter and a checkpointed save, the second impact waited 189.5–204.3 ms to start. Its own handler needed 2.4–4.5 ms. The first shot's fragment phase alone took 194–217 ms. The server has about 106 ms from the first impact to the second shot's deadline at the tested distance and fire rate.

The strongest change across varying fragment patterns was reusing unchanged nerve and bone signals. It cut median paired replay time by 3.5%, but in the live duels it moved the second confirmation from 40.5 to 49.8 ms. Base met the deadline on 146 of 192 triggers, Signal on 143. The [integration branch](https://github.com/urcades/clash/tree/perf/clash-frame-time) now keeps the per-round timing evidence when a trigger is refused and adds a balanced four-build comparison. The three runtime experiments stay on separate branches. There was no change to production.

## Local Shellshock

[All 32 attempts](performance-damage-live.csv) use real WebSocket clients in the Yard on Linux loopback. The first report in this series described a [491 ms follow-up](performance-burst-cpu.md#a-half-second-delay-round-by-round). These trials exercise the same class of delays. Each server starts from a fresh seed and warms up for 1.8 seconds. The player fires 12 rounds at 90 ms intervals. The server uses CPUs 0 and 1. The clients use CPU 3. Each layout has four pairs and alternates which server runs first. Base is `before` in the files and Signal is `after`.

- **Duel** has two players. **Bots** adds three bots.
- **Nearby** adds a third stationary armoured fighter 2.13 m from the target with zero bots.
- **Checkpoint** uses that same nearby layout after one Fold3 checkpoint before the server opens the save.

The deadline is 50 ms from the trigger to an authoritative contact result, including about 34 ms of simulated flight over 28.3 m. It includes misses. Contact time starts later when the client submits the trajectory. The table uses milliseconds, medians for the first and second confirmation and fragment counts, and nearest-rank p95 over individual triggers in complete matches. Each shot in a volley depends on earlier shots. Individual confirmations are not independent samples.

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 4/4 | 120.0 | 58.0 | 40.5 | 3/4 | 62.3 | 43/48 | 27.5 | 92.9 |
| Duel | signal | 4/4 | 120.0 | 64.6 | 49.8 | 2/4 | 65.1 | 41/48 | 30.4 | 138.9 |
| Bots | base | 4/4 | 140.5 | 53.3 | 74.8 | 2/4 | 112.0 | 40/48 | 77.9 | 249.1 |
| Bots | signal | 4/4 | 120.0 | 48.6 | 80.0 | 2/4 | 92.4 | 42/48 | 35.1 | 131.8 |
| Nearby | base | 4/4 | 246.0 | 56.3 | 183.1 | 0/4 | 184.5 | 32/48 | 149.9 | 295.3 |
| Nearby | signal | 4/4 | 268.0 | 59.5 | 242.5 | 0/4 | 241.0 | 32/48 | 206.1 | 328.5 |
| Checkpoint | base | 4/4 | 245.0 | 58.6 | 215.4 | 0/4 | 197.2 | 31/48 | 162.6 | 277.1 |
| Checkpoint | signal | 4/4 | 277.5 | 71.7 | 258.6 | 0/4 | 249.3 | 28/48 | 214.8 | 270.5 |

All eight duels met the same fragment-count criteria. Base met the second-shot deadline in three and Signal in two of their respective four duels. Signal won one of the four pairs on that round. Its median within-pair delay increased 13.0 ms, with 12.7 ms more time waiting for dispatch. The two builds each met the second-shot goal twice in four bot matches. The overall p95 with bots fell from 112.0 to 92.4 ms. Only one bot pair saw the same two-burst workload and the second shot there slowed by 5.2 ms. This sample cannot establish a bot-specific improvement.

### Matched explosion counts

For the two-player cases, both builds must complete two bursts with 120 fragment hits. Nearby and Checkpoint require four bursts on both sides with every fragment hit accounted for. [The selection rules](../tools/perf/volley-summary.py) do not hold exact hit positions constant. The time at which a grenade goes off affects fragment directions. Layouts with no qualifying pair are omitted here.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 4 | 120.0 | 58.0 | 40.5 | 3/4 | 62.3 | 43/48 | 27.5 | 92.9 |
| Duel | signal | 4 | 120.0 | 64.6 | 49.8 | 2/4 | 65.1 | 41/48 | 30.4 | 138.9 |
| Bots | base | 1 | 120.0 | 53.3 | 37.7 | 1/1 | 53.3 | 11/12 | 19.1 | 53.3 |
| Bots | signal | 1 | 120.0 | 50.0 | 42.9 | 1/1 | 92.4 | 10/12 | 15.1 | 92.4 |
| Nearby | base | 2 | 285.0 | 60.3 | 238.1 | 0/2 | 205.8 | 15/24 | 172.1 | 295.3 |
| Nearby | signal | 2 | 278.5 | 73.3 | 233.7 | 0/2 | 201.1 | 16/24 | 167.0 | 266.3 |
| Checkpoint | base | 2 | 273.5 | 64.0 | 255.3 | 0/2 | 233.6 | 15/24 | 198.9 | 277.1 |
| Checkpoint | signal | 2 | 277.5 | 73.2 | 258.6 | 0/2 | 249.3 | 13/24 | 214.8 | 267.9 |

## Tracking answers by projectile

[The round trace](../tools/perf/round_trace.py) now joins each attempted trigger with the later impact's server queue time, handler time and work after the reply. It also keeps the original trigger receipt, acknowledgement and client contact timings. Each match has its own sequence of projectile IDs. Missing data stays blank. Relative time offsets on two machines cannot be subtracted directly.

[Every attempt in trigger order](performance-damage-rounds.csv) includes the layout, build, pair, trigger number, projectile and body. Only the complete-match tables above depend on having all twelve responses. This lets a later failed trigger leave an earlier slow shot visible.

All 32 attempts completed with 12 replies and no reported CPU quota throttles. Base met the goal on **146 of 192** triggers and Signal on **143 of 192**. Pooled p95 went from 181.7 to 185.2 ms. All 16 nearby and checkpointed second shots missed the goal. In each of these two layouts only two pairs qualified with four bursts and Signal won one. The worst second shot in this comparison was on Signal in Nearby pair one. The 328.5 ms confirmation included 284.9 ms waiting for dispatch and 1.4 ms inside the handler.

Of the **95 late replies**, 44 waited over 50 ms for dispatch alone. In 35 the time to submit the trajectory plus the time in the contact handler already exceeded 50 ms. These groups can overlap. Even eliminating every dispatch wait on paper would still leave 43 late confirmations at the same measured flight and delivery times.

| Interval across 384 shots | Median ms | p95 ms | Maximum ms |
| --- | ---: | ---: | ---: |
| Trigger to contact submission | 34.40 | 35.99 | 97.89 |
| Contact dispatch wait | 0.11 | 143.61 | 284.94 |
| Handler until reply enqueue | 2.97 | 19.48 | 55.83 |
| Contact round trip minus dispatch and handler | 0.44 | 4.64 | 71.11 |

The last row is an estimate of time outside the measured server intervals. It can include buffering, socket I/O, client scheduling and measurement overlap. The [server](../game/src/session.rs) timestamps the end after passing the response to the sender. The [client](../tools/perf/shellshock.mjs) times its own send and receive callbacks. There were 25 negative differences down to −3.12 ms. I kept those values. This difference cannot measure network delay in isolation.

The only two differences over 50 ms were in the same volley, Nearby pair four on Base. On shots two and three the differences were 71.1 and 68.7 ms. The client recorded both confirmations within 0.05 ms of one another. Shot four took 97.9 ms just to submit its contact. Across all 384 rounds only four exceeded 50 ms before submission. A future check should record the socket write time and client event loop delay alongside dispatch.

## Where the first impact spends time in a live match

[These nine extra matches](performance-damage-openings.csv) use the separate diagnostic server. Three runs per layout record everything from the first rifle impact to the end of the opening explosion chain with no bots. In each run the first player's shot is the only source of these strikes. The table reports medians of the summed costs by attack type in milliseconds. The last four columns are included in Damage. Each group in the raw data repeats the same round and detonation totals on three rows. Count them once per run.

| Layout | Attack | Count | Setup | Contact | Damage | Tail | Split | Wounds | Tissue | Signal |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| duel | impact | 1 | 8.07 | 0.91 | 5.34 | 5.58 | 0.77 | 0.66 | 1.58 | 0.04 |
| duel | fragments | 120 | 9.78 | 11.72 | 10.91 | 11.74 | 2.51 | 0.31 | 0.40 | 1.11 |
| duel | pressure | 2 | 0.08 | 3.66 | 2.77 | 3.21 | 0.59 | 0.54 | 0.83 | 0.04 |
| nearby | impact | 1 | 7.38 | 0.82 | 5.29 | 2.71 | 1.00 | 0.61 | 1.74 | 0.04 |
| nearby | fragments | 207 | 25.85 | 27.17 | 45.28 | 31.30 | 13.57 | 3.32 | 4.49 | 1.44 |
| nearby | pressure | 6 | 1.94 | 10.38 | 9.79 | 8.16 | 1.12 | 2.29 | 2.27 | 0.04 |
| checkpoint | impact | 1 | 8.79 | 0.88 | 9.30 | 2.16 | 0.79 | 0.64 | 5.25 | 0.04 |
| checkpoint | fragments | 252 | 49.97 | 33.79 | 70.84 | 39.61 | 16.30 | 5.86 | 13.85 | 1.75 |
| checkpoint | pressure | 8 | 3.06 | 12.36 | 18.41 | 8.48 | 1.27 | 2.50 | 6.97 | 0.05 |

All nine matches completed. The three duels each triggered two bursts and all three second shots came back in 36–37 ms. Only the first duel also confirmed the opening round within 50 ms. The three fresh nearby fights each triggered three bursts. Their second shots needed 130–148 ms. These are different fights, so the differences include how much tissue the grenades hit.

| Checkpoint trial | Bursts | Fragment hits | Fragment phase | Pressure phase | Follow-up CPU | Runnable wait | Second dispatch wait | Second handler | Second confirmation |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 3 | 208 | 204.8 | 39.5 | 208.5 | 38.3 | 196.4 | 2.7 | 240.5 |
| 2 | 4 | 270 | 194.4 | 57.0 | 217.7 | 37.7 | 189.5 | 2.4 | 226.3 |
| 3 | 4 | 252 | 217.2 | 50.4 | 224.7 | 43.9 | 204.3 | 4.5 | 243.8 |

**All times are milliseconds.** The fragment and pressure phases are wall time including preparation and cleanup, with nested bursts charged only to the child. CPU and runnable wait cover the whole follow-up, including the work of breaking the environment. Dispatch wait overlaps that follow-up. Adding these columns would double count time.

A player firing every 90 ms with roughly 34 ms of flight has about **106 ms** from the first contact until the next confirmation deadline. The fragment phase alone took 194–217 ms. Removing all pressure work would still have left these rounds late. Scheduling alone cannot close this gap either. The first follow-up consumed over 208 ms of CPU in each checkpointed trial, even before counting either primary impact.

## Three experiments on the same server revision

The [equipment tests](https://github.com/urcades/clash/blob/perf/clash-gear/docs/performance-equipment.md) caught a **504 ms follow-up** after a chain of four grenades. The second contact's own handler took 6 ms. It spent 463 ms waiting for the first shot's consequences. Fragment damage included 137 ms of work even before counting transaction finalization or pressure blows. All three experiments below try to shorten that work without replying before commit, dropping damage events or reordering player inputs.

I used [dd76b6d](https://github.com/urcades/clash/commit/dd76b6d) for the reference sources. Each optimization starts there and changes a single aspect of the simulation. This excludes the earlier experimental inventory cache and armour changes. For the control I reused a release built from the same game code at [5c3b195](https://github.com/urcades/clash/commit/5c3b195), with the current replay example linked against that library.

- **Signal** at [cbb9969](https://github.com/urcades/clash/commit/cbb9969) compares the ordered cells that carry nerve or bone signals, the tissue type and the fighter. These inputs include one cell per surviving body part and the order of cells at overlapping joints. When they match, a prior committed strike already set all 16 signal rows. Skip both the connectivity walk from the brain and those writes. A gap between writer epochs or a rejected transaction discards the cache. This relies on a strike having only one place that writes a fighter's signal.
- **Mask** at [e8eb45a](https://github.com/urcades/clash/commit/e8eb45a) tracks the remaining candidate cells of a wide pressure sweep with one 64-bit word per grid row. A row starts with every slot eligible. Contact or an empty slot clears one bit, while a miss stays eligible at the next instant. Scan from low to high bits to keep contact order. Wider rows, uncached strikes and forearm passes still use the old scan.
- **Wounds** at [086ee29](https://github.com/urcades/clash/commit/086ee29) takes advantage of a cut that leaves no detached piece. Every surviving voxel then belongs to the same body. A small table of surviving parts resolves the owner of both existing and new wounds without two whole-body arrays or searches per wound. A missing part loses its wounds. If a piece comes off, the original nearest-cell search still handles transferred wounds and both sides of each severed face.

### How the comparisons work

The [driver](../tools/perf/fold-feeds.py) arranges the four builds in a Williams design. In four consecutive trials each build occupies each position once and immediately follows each other build once. The first warm-up is excluded. All use locked release builds and the same pinned Fold3 revision on a Linux machine with an AMD EPYC 9V74 and a four-CPU quota. The job pins the disk runs to CPU 0 and the varying poses to CPU 1. These timings exclude world creation, connection, flight, network delay and rendering. They measure the initial rifle impact through the last consequence.

For each row the times are medians in milliseconds. The change is the median percentage difference from Base within the same trial or seed and pose. A win means strictly lower elapsed time. Timing noise can make a small change appear to reverse direction. The replay tests hold actions constant and the WebSocket matches test whether savings survive scheduling and combat variation.

### Fresh and checkpointed saves

[Eight repetitions per case](performance-damage-disk.csv) use the same fragment directions for every build. Chain detonates two grenades on one fighter. Nearby adds an armoured fighter 2.13 m away. Crossfire has two targets in close quarters. The wal store is a newly seeded save. The default store has one Fold3 checkpoint before the shot.

| Case | Store | Base | Signal | Change | Wins | Mask | Change | Wins | Wounds | Change | Wins |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 107.8 | 90.2 | -13.4% | 7/8 | 88.2 | -14.5% | 6/8 | 93.3 | -14.9% | 6/8 |
| chain | default | 135.8 | 127.8 | -14.0% | 5/8 | 111.2 | -19.3% | 7/8 | 121.3 | -10.1% | 5/8 |
| nearby | wal | 165.0 | 198.1 | +17.2% | 1/8 | 168.5 | -3.1% | 5/8 | 165.8 | +0.5% | 3/8 |
| nearby | default | 230.2 | 220.4 | -1.0% | 4/8 | 235.6 | -1.9% | 6/8 | 240.8 | +7.4% | 1/8 |
| crossfire | wal | 314.7 | 331.7 | +4.2% | 2/8 | 331.3 | +1.0% | 3/8 | 327.8 | +5.0% | 3/8 |
| crossfire | default | 399.9 | 397.7 | +1.9% | 3/8 | 419.4 | -2.4% | 5/8 | 390.2 | +0.3% | 4/8 |

The pressure mask won 32 of the 48 comparisons. Its best results were in the single-target chain. The same optimization barely changed the nearby and crossfire cases. In checkpointed crossfire, for example, taking a ratio of the overall medians would give a slowdown, while the median within-trial difference was a 2.4% speedup. The median paired CPU time rose 4.9%. This disagreement is a warning about noise. All three optimizations looked fast in the single-target fight, even though they affect quite different fractions of the total work.

### Varying poses and fragment directions

[Four repetitions](performance-damage-varied.csv) use in-memory stores and 16 seeds for each of two poses. The first set keeps the fighter standing. The second changes the pose for fragments, then returns to the standing pose for pressure. Each combination of pose and seed contributes its median time across four trials. The four-burst subset isolates longer chains.

| Poses | Bursts | Base | Signal | Change | Wins | Mask | Change | Wins | Wounds | Change | Wins |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | all | 167.9 | 160.2 | -1.3% | 9/16 | 160.2 | -0.4% | 8/16 | 169.0 | +1.0% | 8/16 |
| nearby | 4 | 170.0 | 173.7 | -3.8% | 7/10 | 169.7 | -0.4% | 5/10 | 175.1 | +2.8% | 4/10 |
| moving | all | 163.7 | 157.0 | -4.0% | 12/16 | 164.3 | +0.8% | 6/16 | 160.8 | -2.2% | 10/16 |
| moving | 4 | 165.2 | 158.7 | -4.0% | 10/14 | 166.1 | +0.8% | 6/14 | 164.3 | -1.4% | 8/14 |
| combined | all | 166.0 | 157.0 | -3.5% | 21/32 | 163.7 | +0.8% | 14/32 | 164.3 | -0.4% | 18/32 |
| combined | 4 | 168.7 | 162.3 | -4.0% | 17/24 | 168.2 | +0.8% | 11/24 | 168.2 | +0.1% | 12/24 |

Signal was the strongest across the 32 combinations, with 21 wins and median savings of 3.5% in elapsed time and 2.9% in CPU. It also improved 17 of the 24 four-burst combinations. I chose Signal for live testing to see whether these small advantages would survive changing strike times and server contention. Its 17.2% slowdown in the fixed nearby case on a fresh save is a concern. The pressure mask improved only 14 of the 32 combinations and Wounds finished close to even. This comparison tests each change alone.

One reason to be cautious about the percentages is the size of the work they affect. In the separate fixed replay below, all of Signal's fragment computations and writes combined took only 1.53 ms on a fresh save. Even removing every one of them would save about 1% directly in that fight. Differences in fragment paths, code layout, later work and machine load can influence the measured total.

## What takes time inside a strike

The [diagnostic branch](https://github.com/urcades/clash/tree/perf/clash-damage-timing) includes the previous primary-impact and nested-detonation instrumentation. The new [timers](../game/src/benchstat.rs) split the damage interval into 18 consecutive wall-time measurements. Each recorded strike ends at its own commit. A child grenade starts later, so adding parent and child strike times counts each commit once. The [collector](../tools/perf/strike-phases.py) ignores the overlapping slow-strike lines and inclusive grenade timers. It verifies that all the phase totals add up within microsecond truncation, that every strike has a corresponding record and that the checkpoint and fresh runs give identical ordered blow logs and final fingerprints.

This is a separate instrumented build of Base. The timers run under `CLASH_STATS=1`, which adds measurement cost. [Ten pairs](performance-damage-phases.csv) use the same nearby fight, alternating which save goes first. The whole replay time appears on three rows of each run for convenience. Count it once. A row below is the median of ten sums of successful transactions for that kind of attack. **Tail** includes local cleanup, Fold3 commit and hooks. It cannot distinguish time spent in each of those. Armour preparation is included in setup.

| Store | Attack | Strikes | Entry | Setup | Of which armour | Contact | Damage | Tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wal | impact | 1 | 0.00 | 1.83 | 0.96 | 0.60 | 4.19 | 1.56 |
| wal | fragments | 276 | 0.20 | 21.19 | 14.44 | 28.40 | 33.93 | 20.15 |
| wal | pressure | 8 | 0.00 | 0.87 | 0.63 | 12.09 | 12.25 | 6.05 |
| default | impact | 1 | 0.00 | 3.19 | 1.94 | 0.69 | 8.04 | 0.66 |
| default | fragments | 276 | 0.21 | 40.22 | 29.93 | 30.18 | 44.67 | 22.93 |
| default | pressure | 8 | 0.00 | 1.38 | 1.08 | 12.83 | 19.55 | 6.94 |

### Inside damage

All columns are milliseconds. The first three show a fresh save. The last three show the same combat after one checkpoint. Each column sums to the damage stage before taking medians and rounding. An interval displayed as 0.00 ms may include work under five microseconds.

| Interval | First hit | Fragments | Pressure | First hit after checkpoint | Fragments after checkpoint | Pressure after checkpoint |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Gear | 0.06 | 3.39 | 0.84 | 0.11 | 5.85 | 2.05 |
| Cells | 0.09 | 2.61 | 0.97 | 0.11 | 3.00 | 1.02 |
| Parts | 0.02 | 0.39 | 0.05 | 0.02 | 0.42 | 0.06 |
| Split | 0.54 | 10.40 | 1.56 | 0.62 | 11.02 | 1.66 |
| Follow | 0.01 | 0.25 | 0.14 | 0.01 | 0.28 | 0.16 |
| Wounds | 0.57 | 2.87 | 2.99 | 0.58 | 2.94 | 3.31 |
| Kept | 0.02 | 1.17 | 0.07 | 0.02 | 1.28 | 0.09 |
| Signal | 0.03 | 1.53 | 0.07 | 0.04 | 1.68 | 0.08 |
| Bones | 0.01 | 1.30 | 0.31 | 0.01 | 1.57 | 0.36 |
| Tissue | 1.53 | 2.77 | 3.54 | 4.87 | 7.00 | 8.92 |
| Release | 0.97 | 2.62 | 0.76 | 1.15 | 3.07 | 0.81 |
| Extras | 0.04 | 0.42 | 0.10 | 0.05 | 0.50 | 0.11 |
| Pain | 0.04 | 1.20 | 0.04 | 0.07 | 1.57 | 0.05 |
| Debris | 0.00 | 0.16 | 0.01 | 0.01 | 0.17 | 0.01 |
| Vitals | 0.00 | 0.10 | 0.00 | 0.00 | 0.10 | 0.00 |
| Ledger | 0.00 | 0.17 | 0.06 | 0.00 | 0.19 | 0.07 |
| Harm | 0.05 | 0.72 | 0.07 | 0.06 | 0.98 | 0.10 |
| Finish | 0.16 | 2.14 | 0.46 | 0.32 | 2.30 | 0.46 |

**Reading the damage intervals.** The [strike code](../game/src/strike.rs) records the end of each interval. Gear includes armour hits, wear and what happens to the projectile. Cells builds the surviving tissue projection and checks loose armour. Parts covers per-body bookkeeping around a cut. Split runs the connectivity walk and creates detached pieces. Follow handles lodged items, paint and cut inputs. Wounds assigns existing and new open wounds to their owners. Kept collects surviving tissues and checks lungs. Signal computes and writes nerve or bone connectivity. Bones includes fracture checks and internal wounds. Tissue writes changed voxels and updates swelling. Release checks whether held items must fall. Extras includes bandages, grenade contacts, lodged shafts and item damage. Pain includes death, pain and fire effects. Debris handles piece limits. Vitals checks organs and unconsciousness. Ledger persists wound changes and checks plugs. Harm writes injury history. Finish includes strike records, growth, pushes, logging and returning cached geometry.

Adding up each phase across the three attack types within a run, then taking the median, gives **7.89 → 21.36 ms for tissue writes and swelling** and **28.20 → 30.63 ms for commit and cleanup** from fresh to checkpointed. Splitting costs 12.57 → 13.37 ms and wound assignment costs 6.57 → 6.97 ms. The median total replay goes from 155.9 to 216.5 ms. The biggest single damage interval for fragments was Split in both stores. Tissue was the largest for both the first hit and the pressure strikes. The measurements do not isolate storage reads, sorted writes and swelling within the Tissue interval.

## Next performance targets

1. **Count reads and writes for tissue.** The [current writer](../game/src/strike.rs) already sorts edits stably before touching Fold3. Count prior-value reads, row comparisons, changed cells and repeated keys in each run. Time the sort, typed table operations and swelling separately. In particular, check how often neighbouring cells on a detached limb cause repeated probes of the same checkpoint block. A prototype using a sorted cursor must see the transaction's pending writes and preserve a crush followed by a removal of the same cell.
2. **Separate transaction finalization from cleanup.** Compare time spent dropping the strike's temporary buffers, deriving Fold3 changes, publishing to subscribers and storage maintenance. The current Tail interval includes them all. The workload does hundreds of short writes. Even a saving of 25 microseconds per fragment would yield only 6.9 ms over 276 fragments. This is useful for a near miss in a duel, insufficient for a half-second stall.
3. **Test the cost of one authoritative simulation step.** For the long chains, benchmark one isolated ordered damage simulation that tracks exactly which cells and pieces change. Compare with the current per-strike transactions. Preserve every intermediate wound, item transfer, death, trigger refusal, event and reader-visible ordering. Keep this in replay only until concurrent writers, rollback, pressure-triggered chains and subscriber delivery have equivalent semantics. Sending a later shot past a pending grenade could let an incapacitated fighter fire.

These runs measure server confirmations over loopback in Shellshock. They provide no production, Deathmatch or browser frame-time estimate. The 50 ms goal still needs independent checks for moving opponents, real network jitter and time to visible feedback. An 850 m/s projectile already spends 50 ms in flight over 42.5 m.

## Checks

All three experiments and the diagnostic build separately reproduced the 64 reference fights, including every ordered `blow:` line. Each build matched 1,907 records in the two-grenade chain, 3,881 for the nearby fighter, 6,848 in crossfire and 4,316 with a moving pose. The records cover 16,952 strikes per build. This checks the selected state, order and logs recorded by [the replay](../game/examples/perf-chain.rs). It does not cover every possible combat state or concurrency pattern.

I also merged the diagnostic, signal, mask and wound patches in a disposable test checkout. **113 focused Rust tests passed**, with six ignored. These include the 64-cell mask boundary, sparse rows, angled sweeps, nerve and bone conduction, loss of signal after an intervening transaction, wounds on missing parts, severed limbs and nested detonations. There were 25 passing Python performance tests in the diagnostic checkout. The full project suite was outside this run.

For a [separate rejection check](performance-damage-control.csv) I delayed the first send by 65 ms. This intentionally compressed the gap to the second trigger to 24.9 ms. The server refused it with 58 ms remaining on the weapon timer. The missing second reply stayed blank. The third shot retained its own 211.6 ms dispatch wait. This functional check ran while other builds were compiling and contributes no samples to the comparisons.

## Reproduction

Use the [diagnostic checkout](https://github.com/urcades/clash/tree/perf/clash-damage-timing), Linux, Rust 1.93.1, Python 3.12, Node 24, the client assets and a fetched Cargo cache. Fetch the referenced branches first. Keep the working directory at the repository root. The checks below stop on any difference in the recorded actions. The detached checkouts live in a new temporary directory.

```bash
set -euo pipefail
work=$(mktemp -d)
for spec in base=dd76b6d signal=c285fed mask=e8eb45a wounds=086ee29 timed=259655a; do
  label=${spec%=*}
  d="$work/$label"
  mkdir "$d"
  git worktree add --detach "$d/src" "${spec#*=}"
  (cd "$d/src" && CARGO_TARGET_DIR="$d/build" cargo build --locked --offline \
    --release -p duel --lib --bin duel --example perf-chain --example perf-seed)
  cp "$d/build/release/duel" "$d/build/release/examples/perf-chain" "$d/"
  git worktree remove "$d/src"
  for case in chain nearby crossfire moving; do
    case "$case" in
      chain) flags=(--sweep);;
      moving) flags=(--nearby --posed-sweep);;
      *) flags=("--$case" --sweep);;
    esac
    CLASH_REPLAY_SESSION=1 "$d/perf-chain" "${flags[@]}" \
      | grep -E '^(seed=|blow: )' > "$d/$case.txt"
    diff -q "$work/base/$case.txt" "$d/$case.txt"
  done
done
args=("$work"/{base,signal,mask} --builds base signal mask --fourth wounds "$work/wounds")
driver=tools/perf/fold-feeds.py
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 4 > "$work/varied.csv" &
pid=$!
taskset -c 0 python3 -B "$driver" disk "${args[@]}" --repeats 8 > "$work/disk.csv"
taskset -c 0 python3 -B tools/perf/strike-phases.py "$work/timed/perf-chain" \
  --pairs 10 > "$work/phases.csv"
wait "$pid"
```

The server trials use the same seed binary for both servers. Adjust CPU IDs and the port as needed.

```bash
export CLASH_TRACE_ROUNDS=1 WARMUP_MS=1800 PORT=19947 SERVER_CPU=0,1 CLIENT_CPU=3
pair=(taskset -c 3 python3 -B tools/perf/volley.py "$work/base/duel" \
  "$work/signal/duel" "$work/base/build/release/examples/perf-seed" --pairs 4 --cadence-ms 90)
"${pair[@]}" --close --case 2,0,1040 --case 2,3,1040 > "$work/duels.csv" 2> "$work/duels.log"
"${pair[@]}" --nearby > "$work/nearby.csv" 2> "$work/nearby.log"
CLASH_SEED_CHECKPOINT=1 "${pair[@]}" --nearby > "$work/table.csv" 2> "$work/table.log"
for tag in duels nearby table; do
  python3 -B tools/perf/volley-summary.py "$work/$tag.csv" --paired --budget
  while read -r build trial layout dir; do
    python3 -B tools/perf/round_trace.py "$dir" > "$work/$tag-$layout-$trial-$build.csv"
  done < "$work/$tag.log"
done
```

To check that a missing reply leaves the round sequence intact, use the disposable client with a delay before the first send. This intentionally tries to make the weapon refuse the second shot. The launcher then exits with an error and keeps the trace. The outcome depends on scheduling.

```bash
export SERVER_BIN="$work/base/duel" SEED_BIN="$work/base/build/release/examples/perf-seed"
export FIXED_SEATS=1 CLOSE_SEATS=1 NEARBY_SEAT=1 HUMANS=3 BOTS=0
export KIND=0 HEIGHT_MM=1040 WINDOW_MS=3200 CADENCE_MS=90
rc=0
CLASH_FIRST_SEND_PAUSE_MS=65 bash tools/perf/shellshock.sh 2> "$work/control.log" || rc=$?
echo "Control exit $rc"
dir=$(sed -n 's/^Benchmark files in //p' "$work/control.log")
python3 -B tools/perf/round_trace.py "$dir" > "$work/control.csv"
```

For the nine diagnostic matches, use the same tracing and fixed-seat variables as the control above, with the diagnostic server and no induced delay. Retain the server log up to the first `stats: shot body=1` line for each match. Sum the impact, fragments and pressure records separately using `stages` in [the collector](../tools/perf/strike-phases.py). The detonation lines give the exclusive wall times per phase.

```bash
export SERVER_BIN="$work/timed/duel"
for i in 1 2 3; do
  for layout in duel nearby checkpoint; do
    export NEARBY_SEAT=1 HUMANS=3 CLASH_SEED_CHECKPOINT=0
    if [ "$layout" = duel ]; then export NEARBY_SEAT=0 HUMANS=2; fi
    if [ "$layout" = checkpoint ]; then export CLASH_SEED_CHECKPOINT=1; fi
    bash tools/perf/shellshock.sh > "$work/trace-$layout$i.json" 2> "$work/trace-$layout$i.log"
  done
done
```
