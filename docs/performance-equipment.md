# Equipment reads during grenade chains

**The cache reduced repeated database work. The live game still missed the 50 ms target.** In the controlled bystander fight, inventory reads fell from 20,551 to 732. Median armour preparation after a checkpoint fell from 33.5 to 14.6 ms. The combined build improved 24 of 32 varying fragment patterns and cut the median paired time by 4.6%.

**Keep the runtime changes on experimental branches.** Across the first 48 local match attempts, second confirmation in a two-player duel moved from 45.0 to 49.4 ms. The checkpointed bystander fight moved from 253.0 to 301.0 ms over all complete runs, with a different distribution of explosions. In 24 additional matches testing Inventory alone, the [slowest baseline reply](performance-equipment.md#a-504-ms-confirmation-on-base) took 504 ms, including 463 ms waiting for dispatch. All 35 complete bystander matches across the two studies missed the second-shot deadline. This is the same class of delay as the [earlier half-second stall](performance-burst-cpu.md#a-half-second-delay-round-by-round). The fights differed, so comparing the two worst waits cannot establish a speedup.

The [integration branch](https://github.com/urcades/clash/tree/perf/clash-frame-time) includes the disk comparisons and optional checkpointed match seed. The [inventory](https://github.com/urcades/clash/tree/perf/clash-gear-inventory), [armour rules](https://github.com/urcades/clash/tree/perf/clash-gear-rules) and [combined](https://github.com/urcades/clash/tree/perf/clash-gear) changes remain available for further tests. Nothing was deployed. The tests covered local Shellshock and simulated combat. They did not measure production, Deathmatch or browser frame time.

## Compared builds

- **Base** uses the integrated [ad82c8b](https://github.com/urcades/clash/commit/ad82c8b) game code.
- **Inventory** adds [dfb0187](https://github.com/urcades/clash/commit/dfb0187) for the committed inventory cache.
- **Gear** combines Inventory with [54cf13d](https://github.com/urcades/clash/commit/54cf13d) for the armour rules and material checks at [d5edc26](https://github.com/urcades/clash/commit/d5edc26). This measures their incremental effect when Inventory is enabled. The later commits only add tests, measurement tools and documentation.

All three use standard locked release builds, without a compiler training profile or patches to Fold3. For Base I reused the release library and server from 5c3b195. The game sources, client assets, crates and dependency lock match ad82c8b. The same current replay source was compiled against all three libraries.

## Local Shellshock

The [match records](performance-equipment-live.csv) include all attempts. Each layout has six pairs, alternating which build runs first. The Yard server has CPUs 0 and 1 and the WebSocket clients use CPU 3. Each test starts from fixed seats, prepares the world for 1.8 seconds and fires 12 rounds at 90 ms intervals across 28.3 m. Bots adds three bots to a two-player duel. Nearby places another stationary armoured rifleman 2.13 m from the target, without bots. Checkpoint uses the same Nearby setup with one Fold3 checkpoint before the server opens the saved match. An actual long match may have warmer caches, multiple tables, more accumulated damage and concurrent checkpoint work.

**Trigger time** runs from pulling the trigger to receiving the authoritative impact result, including about 34 ms of simulated flight. The fire acknowledgement alone cannot count as a hit result. Contact time starts later at trajectory submission. All times are milliseconds. First and second are medians for those shots, fragment hits are median counts and p95 uses nearest rank over all rounds in each group. Shots in a volley are correlated. A confirmed impact can report a miss.

### All complete matches

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6/6 | 120.0 | 55.7 | 45.0 | 3/6 | 60.2 | 65/72 | 25.9 | 81.7 |
| Duel | gear | 6/6 | 120.0 | 66.4 | 49.4 | 3/6 | 69.4 | 63/72 | 35.0 | 82.9 |
| Bots | base | 5/6 | 120.0 | 50.9 | 47.8 | 3/5 | 59.8 | 53/60 | 24.6 | 229.9 |
| Bots | gear | 5/6 | 120.0 | 54.0 | 50.3 | 2/5 | 70.9 | 51/60 | 36.2 | 185.8 |
| Nearby | base | 6/6 | 220.0 | 52.8 | 180.7 | 0/6 | 180.3 | 56/72 | 146.4 | 200.0 |
| Nearby | gear | 6/6 | 265.0 | 62.7 | 195.4 | 0/6 | 194.5 | 52/72 | 160.9 | 267.4 |
| Checkpoint | base | 6/6 | 272.0 | 62.0 | 253.0 | 0/6 | 285.2 | 46/72 | 251.5 | 392.1 |
| Checkpoint | gear | 5/6 | 210.0 | 80.1 | 301.0 | 0/5 | 284.7 | 38/60 | 250.7 | 354.8 |

45 of 48 matches finished with 12 impact confirmations. Across those matches, Base returned 220/276 (79.7%) on time and Gear returned 204/264 (77.3%). Pooled p95 was 180.3 → 185.8 ms. There were no reported CPU quota throttles during the complete volleys. These groups have different mixes of explosions and bot encounters. Each attempt stays in the raw data. The three incomplete runs are excluded from the timing tables.

The clearest problem is the bystander encounter. **All 23 complete bystander matches missed the second-shot deadline**, even with zero bots. The fresh matches and checkpointed matches have different fragment counts. Compare with the controlled disk replays below to isolate how a checkpoint affects identical game work.

### A 394 ms confirmation in an incomplete volley

Gear's second checkpointed attempt is especially important because it is excluded from the complete-match tables. The [server trace](performance-equipment-stall.txt) records 11 accepted triggers. The [client record](performance-equipment-live.csv) has the response times and the refusal for the sixth round. For this attempt the first five replies have an unambiguous sequence before that refusal.

| Round | Trigger to confirmation ms | Contact waiting for dispatch ms | Handler to enqueue ms |
| ---: | ---: | ---: | ---: |
| 1 | 54.3 | 0.1 | 19.6 |
| 2 | 393.8 | 346.9 | 3.2 |
| 3 | 301.6 | 257.6 | 2.2 |
| 4 | 204.9 | 166.9 | 1.9 |
| 5 | 73.8 | 17.4 | 2.3 |

The first impact triggered four explosions with 278 fragment hits. After sending the first reply the serving thread spent 411.8 ms on the consequences, including 378.9 ms running on CPU and 22.1 ms runnable. That overlaps the dispatch delay of the waiting shots. The measured fragment stages included 59.0 ms for setup, of which 37.7 ms was armour, then 58.2 ms for contact, 107.6 ms for damage and 66.4 ms for commit and cleanup. These stages exclude pressure and other surrounding work. Even removing all measured armour time would leave the second shot well over budget.

The sixth trigger was refused with 48 ms remaining on the weapon timer. The longest client interval between triggers was 133.6 ms. This run lacks the per-round reader timestamps needed to distinguish uneven sends from uneven delivery to the server. The rejection happened after the long wait on shot two. Counting only complete volleys can hide severe stalls.

Two other incomplete runs were bot matches, Base pair two and Gear pair six. Their trigger errors reported flinch. The [benchmark client](../tools/perf/shellshock.mjs) submits a trajectory after simulated flight even if the server refused that trigger, explaining the subsequent missing projectile errors. The [browser](../game/client/gun.js) can remove an unconfirmed projectile on a matching refusal. These results measure server responses to test clients, without observing browser presentation.

### Matched explosions

The [workload rules](../tools/perf/volley-summary.py) require two completed 60-hit bursts in both matches for Duel and Bots. For Nearby and Checkpoint, both matches must record four bursts with every fragment hit accounted for. Pairs still differ in damage because the time of the strike influences fragment directions.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 120.0 | 55.7 | 45.0 | 3/6 | 60.2 | 65/72 | 25.9 | 81.7 |
| Duel | gear | 6 | 120.0 | 66.4 | 49.4 | 3/6 | 69.4 | 63/72 | 35.0 | 82.9 |
| Nearby | base | 1 | 255.0 | 48.7 | 180.3 | 0/1 | 180.3 | 10/12 | 146.4 | 180.3 |
| Nearby | gear | 1 | 260.0 | 52.1 | 194.5 | 0/1 | 194.5 | 9/12 | 160.9 | 194.5 |
| Checkpoint | base | 2 | 273.5 | 71.7 | 326.8 | 0/2 | 307.3 | 15/24 | 273.0 | 392.1 |
| Checkpoint | gear | 2 | 233.5 | 122.3 | 292.9 | 0/2 | 284.7 | 15/24 | 250.7 | 301.0 |

The same matched pairs show the time spent on the consequences of the opening hit after its reply. Follow-up is elapsed time. CPU and runnable are time spent executing and waiting to run on that thread. Dispatch is the second contact's queue delay and handler is its own time to enqueue the result. The dispatch wait overlaps the first follow-up. Armour and tail are totals across the match's fragment strikes, including any bot activity. All entries are medians.

| Layout | Build | Pairs | Follow-up | CPU | Runnable | Dispatch | Handler | Armour | Tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 69.4 | 61.7 | 6.8 | 7.2 | 1.8 | 6.2 | 13.1 |
| Duel | gear | 6 | 68.9 | 59.4 | 9.3 | 13.0 | 2.3 | 6.5 | 14.0 |
| Nearby | base | 1 | 217.8 | 194.5 | 23.9 | 144.5 | 1.5 | 19.0 | 39.4 |
| Nearby | gear | 1 | 228.4 | 178.3 | 49.9 | 159.1 | 1.5 | 13.0 | 46.0 |
| Checkpoint | base | 2 | 341.0 | 267.8 | 71.7 | 289.4 | 2.6 | 48.2 | 56.9 |
| Checkpoint | gear | 2 | 286.7 | 231.3 | 54.1 | 255.6 | 2.3 | 25.8 | 49.4 |

In Duel, Gear was faster on the second shot in two of six pairs. Both builds met the second-shot deadline three times. The first impact is a concern. It took 55.7 → 66.4 ms from the trigger and met the deadline on two versus one of six attempts. The first contact waited just 0.1 ms for dispatch on both builds. Time inside the first handler rose from 21.4 to 29.3 ms and serving thread CPU rose from 16.3 to 24.7 ms. The first bullet still uses a fresh inventory. Small samples and variation in primary impact cost limit how much of this difference we can assign to the cache.

No bot pair had exactly two qualifying bursts on both sides. Only one fresh and two checkpointed bystander pairs qualified. In the fresh pair Gear used 16.2 ms less follow-up CPU but waited 26.0 ms longer to run. With a checkpoint, median armour preparation fell 48.2 → 25.8 ms and second confirmation fell 326.8 → 292.9 ms. Gear won only one of the two pairs and these matches had fewer fragment hits on Gear. This is insufficient evidence for a reliable improvement.

### Every four-burst fight

These **unpaired** medians include every completed four-burst volley, even if its partner had a different number of explosions. CPU and runnable cover the first follow-up. Dispatch and handler refer to shot two. The final column counts on-time confirmations from the fifth round on.

| Layout | Build | Matches | Hits | Armour | CPU | Runnable | Dispatch | Handler | Second | Third | Fourth | Rounds 5–12 ≤50 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nearby | base | 3 | 255.0 | 19.3 | 176.0 | 40.9 | 145.1 | 1.5 | 181.1 | 93.7 | 36.0 | 24/24 |
| Nearby | gear | 4 | 271.0 | 16.4 | 193.4 | 51.9 | 182.8 | 1.4 | 219.6 | 132.8 | 54.6 | 32/32 |
| Checkpoint | base | 5 | 272.0 | 44.9 | 243.5 | 50.7 | 223.8 | 2.6 | 261.5 | 176.8 | 90.2 | 37/40 |
| Checkpoint | gear | 2 | 233.5 | 25.8 | 231.3 | 54.1 | 255.6 | 2.3 | 292.9 | 207.2 | 120.5 | 15/16 |

The next contact's own handler typically needed under 3 ms. Queue delays were two orders of magnitude higher in some fights. On fresh saves every confirmation from shot five onward arrived on time in the four-burst games. With a checkpoint, the same rounds still missed four deadlines out of 56. A reduction in the time taken to prepare armour helped one component but left the large queue in place.

### What it would take to reach 50 ms

For each complete match, add 50 ms to the measured interval between triggers one and two and subtract the first projectile's flight time. Compare that with the CPU time on the serving thread for both primary impacts and the first follow-up. This is an optimistic floor on the reduction needed because it excludes transport, waiting and the second fire transaction. The Linux scheduler counters can lag one tick. Differences and percentages are computed per match before taking medians.

| Layout | Build | Matches | Available ms | Serial CPU ms | Over budget | CPU minus available ms | Minimum cut (%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 105.6 | 78.9 | 0 | -26.7 | 0.0 |
| Duel | gear | 6 | 103.9 | 83.9 | 0 | -19.4 | 0.0 |
| Bots | base | 5 | 104.7 | 76.7 | 1 | -27.7 | 0.0 |
| Bots | gear | 5 | 104.9 | 79.2 | 2 | -25.7 | 0.0 |
| Nearby | base | 6 | 104.6 | 193.2 | 6 | 88.2 | 45.6 |
| Nearby | gear | 6 | 104.4 | 202.0 | 6 | 96.9 | 47.9 |
| Checkpoint | base | 6 | 104.5 | 260.0 | 6 | 156.0 | 60.0 |
| Checkpoint | gear | 5 | 103.3 | 275.6 | 5 | 172.3 | 62.5 |

## Follow-up with Inventory alone

Gear made the opening confirmation slower in the first six duels. I then ran [24 additional matches](performance-equipment-inventory.csv) to test whether the inventory change alone helped at the two extremes, a fresh duel and a checkpointed match with a bystander. Inventory alternated with a new set of Base runs under the same conditions. Because this follow-up was selected after inspecting earlier results, treat it as exploratory. Compare each build to its own contemporary control. Both raw files label Base as `before`. The first labels Gear as `after` and the follow-up labels Inventory as `after`.

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6/6 | 120.0 | 60.1 | 54.4 | 2/6 | 75.2 | 58/72 | 39.4 | 86.7 |
| Duel | inventory | 6/6 | 120.0 | 69.9 | 56.9 | 2/6 | 106.2 | 58/72 | 69.8 | 191.2 |
| Checkpoint | base | 6/6 | 243.5 | 63.8 | 283.2 | 0/6 | 350.7 | 42/72 | 315.1 | 503.6 |
| Checkpoint | inventory | 6/6 | 276.0 | 69.1 | 234.9 | 0/6 | 265.2 | 48/72 | 231.6 | 396.1 |

Applying the same matching rules gives the following results.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 120.0 | 60.1 | 54.4 | 2/6 | 75.2 | 58/72 | 39.4 | 86.7 |
| Duel | inventory | 6 | 120.0 | 69.9 | 56.9 | 2/6 | 106.2 | 58/72 | 69.8 | 191.2 |
| Checkpoint | base | 1 | 272.0 | 63.8 | 503.6 | 0/1 | 503.6 | 5/12 | 469.6 | 503.6 |
| Checkpoint | inventory | 1 | 275.0 | 75.2 | 396.1 | 0/1 | 396.1 | 6/12 | 358.6 | 396.1 |

In the six duels, Inventory won three pairs on the second shot and met the target just as often as Base. The first confirmation took 9.8 ms longer at the median and the pooled p95 rose by 31 ms. In checkpointed matches the median second confirmation fell by 48.3 ms across all attempts. Only **one** pair qualified for comparison with four bursts on both sides. Its second confirmation improved by 107.5 ms. The other pairs mix different amounts of work. None of these twelve checkpointed matches met the second-shot deadline. The evidence is too limited to justify putting Inventory alone into the integrated build.

### A 504 ms confirmation on Base

The [baseline server trace](performance-equipment-baseline-stall.txt) from Checkpoint pair five shows why the server can feel unresponsive even without bots. The first impact triggered four explosions with 272 fragment hits. The server sent the first response, then spent 521.3 ms resolving the consequences. Its thread ran for 440.3 ms and was runnable for another 78.7 ms. The next impact spent **462.7 ms waiting for dispatch and 6.0 ms in its own handler**. The earlier fire message for that same round waited 496.9 ms. These waits overlap each other and the first round's follow-up work.

| Round | Trigger to confirmation ms | Contact waiting for dispatch ms | Handler to enqueue ms |
| ---: | ---: | ---: | ---: |
| 1 | 63.8 | 0.2 | 29.1 |
| 2 | 503.6 | 462.7 | 6.0 |
| 3 | 417.2 | 377.2 | 2.9 |
| 4 | 325.8 | 286.8 | 3.5 |
| 5 | 239.0 | 199.3 | 2.6 |
| 6 | 151.9 | 112.3 | 2.4 |
| 7 | 65.9 | 27.9 | 2.6 |
| 8 | 37.1 | 0.1 | 2.8 |

Rounds eight through twelve all arrived in under 40 ms. This decline in wait time as the queue drains explains why a player can fire several times with very little feedback and then see multiple results together.

The logged fragment stages spent 90.7 ms in setup, including 70.3 ms in armour preparation, then 58.8 ms on contact, 136.9 ms on damage and 70.5 ms on commit and cleanup. The largest measured stage alone exceeded the available time for the first impact, its consequences and the next impact combined. Even eliminating the second impact’s own 6 ms of processing would leave the player waiting nearly half a second.

## What to change next

**Instrument the live first hit and the pressure strikes separately.** In the main comparison, the median minimum CPU cut required for nearby fights was 46–48% on fresh saves and 60–63% after a checkpoint. Saving ten or twenty milliseconds on inventory cannot close that gap. The longest recorded follow-up spent over 100 ms on fragment damage alone. The current fragment totals also leave pressure, chain coordination and related transactions outside the detailed breakdown.

1. Split the opening handler timer around cold gear placement, wound processing, shattering and commit. Record the projectile ID, number of affected cells and number of broken pieces. The first hit was a bottleneck even though no previous shot was in its way.
2. Record blast pressure and nested strikes with exclusive times. Break damage work into tissue connectivity, newly detached pieces, wound records and equipment updates. Count commits and subscriber work per phase. Avoid adding a nested burst's time twice.
3. Test any reduction against both fresh and checkpointed stores and the moving-pose sweep. In live trials retain the original round IDs and response times even after a refusal, so a slow but valid hit earlier in an incomplete volley remains visible.

A later hit must still observe the armour destroyed, limbs detached, bleeding and deaths caused by the earlier explosion. No scheduling change here admits a later shot against stale state. The 50 ms goal refers to authoritative confirmation at this test distance. At 850 m/s a flight longer than 42.5 m already consumes over 50 ms. A separate time for visible local feedback is useful for longer shots.

## Controlled disk replays

The [disk measurements](performance-equipment-disk.csv) compare all three builds on identical fighters and fragment directions. Chain uses one target. Nearby has two targets 2.13 m apart and Crossfire puts them half a metre apart. WAL leaves the new save in committed memory backed by the write-ahead log. Default explicitly checkpoints it into one table before the first shot. The clock covers the strike and all its consequences, excluding setup of the save, flight, networking and client presentation.

Each row has twelve triplets after a warm-up. Every build order appears twice. The [driver](../tools/perf/fold-feeds.py) checks the real table count, ordered blow log and fingerprints. Each time is a median in milliseconds. Changes are median percentage differences within each triplet against Base. Faster counts strict wins against Base. The percentage can therefore differ from the ratio of displayed medians.

| Case | Store | Base ms | Inventory ms | Gear ms | Inventory change | Faster | Gear change | Faster |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 97.98 | 86.99 | 100.69 | -5.7% | 8/12 | -1.8% | 6/12 |
| chain | default | 118.83 | 120.85 | 133.76 | -4.2% | 8/12 | +3.4% | 6/12 |
| nearby | wal | 166.80 | 157.07 | 161.64 | -4.4% | 8/12 | -0.1% | 6/12 |
| nearby | default | 218.15 | 212.34 | 208.25 | -10.2% | 9/12 | -10.1% | 8/12 |
| crossfire | wal | 365.47 | 358.21 | 330.70 | -3.3% | 7/12 | -9.5% | 9/12 |
| crossfire | default | 447.02 | 413.79 | 419.91 | -12.5% | 9/12 | -10.3% | 9/12 |

Inventory reduced the median paired time in all six cells. Gear helped most on the two checkpointed fights with two targets. There it took 10.1% and 10.3% less wall time than Base, with corresponding CPU reductions of 11.0% and 9.8%. In the checkpointed single-target chain it was slower by 3.4%, winning six and losing six. This is one fixed seed for each layout.

### Changing fragment patterns

[The varied replays](performance-equipment-varied.csv) use fresh in-memory arenas. They repeat 16 nearby patterns with the targets standing and with moving poses for fragments and resting poses for pressure. Each pose and seed has six repetitions, one per order. Take each build's median for that combination, then weight the combinations equally. Four selects the subset with four bursts. The disk replays ran on CPU 0 and these replays on CPU 1 at the same time.

| Poses | Bursts | Base ms | Inventory ms | Gear ms | Inventory change | Faster | Gear change | Faster |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | all | 166.82 | 159.21 | 152.69 | -6.7% | 12/16 | -3.6% | 11/16 |
| nearby | four | 171.42 | 162.53 | 164.83 | -6.6% | 7/10 | -5.3% | 8/10 |
| moving | all | 176.68 | 177.31 | 168.96 | 0.0% | 8/16 | -5.3% | 13/16 |
| moving | four | 179.00 | 180.31 | 171.11 | +0.3% | 7/14 | -5.0% | 11/14 |
| combined | all | 173.38 | 163.64 | 164.83 | -2.4% | 20/32 | -4.6% | 24/32 |
| combined | four | 176.68 | 172.84 | 168.96 | -2.1% | 14/24 | -5.0% | 19/24 |

Gear was faster than Base in 24 of 32 comparisons. The median paired reduction was 4.6% in wall time and 4.0% in CPU time. In the four-burst subset, 19 of 24 improved and median wall time dropped by 5.0%. Inventory alone won 20 of 32, with a 2.4% median reduction.

Adding armour rule reuse on top of Inventory helped most in moving poses. It improved 13 of 16 combinations there, with a median reduction of 5.9%. With standing poses it improved only four of 16 and the median rose 3.9%. Gear was selected for live testing because it improved the most combinations across poses and four-burst fights and reduced CPU in both checkpointed two-target scenarios.

### Inside the bystander replay

In a [separate run](performance-equipment-stages.csv) ten pairs per store alternated Base and Gear on CPU 1, with stage measurements enabled. Values are medians in milliseconds, Base → Gear. The first five columns sum work across the individual fragment strikes before taking medians. Armour includes inventory lookup and sits within setup. The tail includes database commit, hooks and cleanup. Total time also includes the opening rifle impact, pressure and other costs outside those stages. The rules snapshot is prepared before the armour timer, so use total elapsed time and CPU to check for work shifted earlier.

| Store | Setup | Of which armour | Contact | Damage | Tail | Total | Thread CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| wal | 28.35 → 20.59 | 19.33 → 12.93 | 31.85 → 31.84 | 43.05 → 40.49 | 26.11 → 26.28 | 190.81 → 187.34 | 187.29 → 184.32 |
| table | 44.27 → 24.77 | 33.52 → 14.55 | 32.12 → 31.84 | 50.12 → 49.31 | 26.88 → 26.35 | 240.10 → 215.18 | 238.57 → 207.53 |

Gear reduced armour time in **all 20 pairs**. The median within-pair saving was 5.91 ms on fresh saves and 18.95 ms after a checkpoint. The full simulation improved in eight of ten fresh and seven of ten checkpointed fights. Serving thread CPU improved in eight and nine respectively. Commit and cleanup were faster in only four of ten fresh fights and six of ten checkpointed fights. Lowering the number of inventory reads substantially reduced the checkpoint penalty inside armour preparation. It did not eliminate the cost of resolving damage.

## Why these reads repeat

The [checkpoint experiment](performance-checkpoint.md) found that a fresh bystander replay took 166.8 ms. After a checkpoint it took 216.3 ms. In twelve additional pairs, armour preparation slowed in every case. That timer includes reconstructing the target's inventory, resolving armour settings and checking materials before projecting the cells.

A rifle hit can set off two belt grenades on a fighter and two more on the fighter next to them. The server treats fragments and blast pressure as individual strikes. Each strike can sever limbs, change gear or kill a target before the next. Keeping that sequence intact means each strike still needs the committed state at its start. It can often get that state much more cheaply.

### One inventory per fighter during an explosion

[The existing inventory lookup](../game/src/items.rs) walks Fold3's group of held item IDs, then reads each item separately. Many items contribute nothing to armour. The strike also uses this lookup for lodged arrows, stowed weapons, rolls and grenades. The [new cache](../game/src/strike/fragment_inventory.rs) keeps exactly the fields that strike code already computed. It lives only through the synchronous chain, including pressure and nested explosions. Ordinary attacks still do their own reads.

One Fold3 subscription follows the underlying item rows. The [group of held IDs](../game/src/schema.rs) alone cannot reveal a replacement suit, a grenade moving between slots or a change to an arrow's lodged cell. Before a cached lookup, the server drains every committed change under the writer lock and drops both the old and new holder's entries. If the stream closes, all entries expire. A miss calls the original inventory lookup in item ID order. Hands and grenade fuses still use their existing checks. Uncommitted writes never modify the inventory snapshot.

### Armour rules and material checks

[The rules snapshot](../game/src/strike/fragment_rules.rs) contains every tuning override and default at the start of a strike. Armour now uses those values for its ten settings. The same constructor handles explicit reads and cached settings, including conversion of the bar area.

The rules are reusable only over consecutive committed strikes from the same batch. They depend on the invariant that strikes cannot change the global armour settings or item material definitions. Each [fighter's armour](../game/src/strike/fragment_armour.rs) remembers which sequence last checked its materials. A gap in writer epochs forces revalidation against the current materials, including previously missing rows. The item voxels themselves still consume every update. A rejected transaction discards the rules and inventories. Any future change that lets a strike modify global rules or material definitions must also invalidate this optimization.

### Checks

The inventory tests compare with the original read after moving gear between fighters, swapping a heavy suit, changing a lodged cell, changing a belt slot, priming a grenade and editing a stowed weapon. Further checks cover a dropped grenade with only its fuse changed, rollback and loss of the subscription. The armour tests compare with full projection and check tuning overrides, intervening commits and missing material definitions.

### How many reads did the cache avoid?

The [untimed debug audit](performance-equipment-audit.csv) compares each reused inventory with a fresh read, every armour setting with its individual lookup and every skipped material recheck with its table value. Each row covers one full replay from the first rifle strike to the last nested explosion. The inventory columns count only strikes inside the grenade batch. The first bullet still reads its own inventory.

| Fight | Inventory scans | Item point reads | Material rechecks | Initial material reads | Tuning reads avoided |
| --- | ---: | ---: | ---: | ---: | ---: |
| chain | 122 → 11 | 9,125 → 831 | 240 → 2 | 6 | 1,230 |
| nearby | 284 → 10 | 20,551 → 732 | 554 → 10 | 16 | 2,850 |
| crossfire | 488 → 34 | 35,772 → 2,533 | 962 → 16 | 16 | 4,890 |

The bystander replay needed 96.4% fewer inventory point reads. Counts are logical lookups at the game layer. They exclude the work required to deliver and drain Fold3 subscriptions. Initial material reads include full projections rebuilt after any invalidation. The tuning column counts the former ten point queries per strike. The combined build still constructs all armour settings from the snapshot each time it reloads its rules.

Across 64 release replays, all three builds produced the same 16,952 ordered strike records, event fingerprints and selected final state fingerprints. Each set of 16 seeds covered one layout or pose pattern. The chain produced 1,907 records, nearby 3,881, crossfire 6,848 and nearby with moving poses 4,316. The three additional debug replays agreed with the original fixed logs. These comparisons check the [recorded state](../game/examples/perf-chain.rs), with no guarantee for scenarios outside the fixtures.

The focused Rust run passed 73 tests with six ignored, including inventory ownership after rejected writes. All 21 Python performance tool tests passed. The live harness refused to run an older seeding binary with the checkpoint option, as intended. These are focused tests only.

## Reproduction

Use Bash on Linux, the client assets from this checkout, a fetched Cargo cache, Rust 1.93.1, Python 3.12 and Node 24. Run in the checkout with [the new benchmark options](https://github.com/urcades/clash/commit/ab2fe9f). I used a four-CPU quota on AMD EPYC 9V74. Change the CPU IDs for other machines.

```bash
set -euo pipefail
work=$(mktemp -d)
for spec in base=ad82c8b inventory=dfb0187 gear=d5edc26; do
  label=${spec%=*}
  d="$work/$label"
  mkdir "$d"
  git worktree add --detach "$d/src" "${spec#*=}"
  (cd "$d/src" && CARGO_TARGET_DIR="$d/build" \
    cargo build --release --offline --locked -p duel --lib --bin duel)
  release="$d/build/release"
  cp "$release/duel" "$d/duel"
  rustc --edition=2024 -O -L dependency="$release/deps" \
    --extern "duel=$release/libduel.rlib" game/examples/perf-chain.rs -o "$d/perf-chain"
  if [ "$label" = base ]; then
    rustc --edition=2024 -O -L dependency="$release/deps" \
      --extern "duel=$release/libduel.rlib" game/examples/perf-seed.rs -o "$work/seed"
  fi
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

args=("$work"/{base,inventory,gear} --builds base inventory gear)
driver=tools/perf/fold-feeds.py
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 6 > "$work/varied.csv" &
pid=$!
taskset -c 0 python3 -B "$driver" disk "${args[@]}" --repeats 12 > "$work/disk.csv"
wait "$pid"
```

To time the individual stages, give each replay a fresh store. These commands leave the test saves under the temporary path.

```bash
for label in base gear; do
  for mode in wal table; do
    mkdir -p "$work/stage/$label/$mode"
    cat > "$work/stage/$label/$mode/exec" <<'SCRIPT'
#!/bin/bash
set -eu
dir=$(dirname "$0")
CLASH_REPLAY_STORE=$(mktemp -d "$dir/save.XXXXXX")
export CLASH_REPLAY_STORE
if [[ $dir == */table ]]; then
  export CLASH_REPLAY_CHECKPOINT=default
else
  unset CLASH_REPLAY_CHECKPOINT
fi
exec "$dir/../../../$(basename "$(dirname "$dir")")/perf-chain" "$@"
SCRIPT
    chmod +x "$work/stage/$label/$mode/exec"
  done
done
for mode in wal table; do
  CLASH_STATS=1 CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 1 \
    node tools/perf/fragments.mjs "$work/stage"/{base,gear}/"$mode/exec" 10 --nearby \
      > "$work/$mode-stages.csv"
done
```

For local WebSocket matches, hold the seeding binary fixed across servers and alternate which server goes first in each pair. The checkpoint switch requires the seed to confirm that it wrote one table.

```bash
export WARMUP_MS=1800 PORT=19931 SERVER_CPU=0,1 CLIENT_CPU=3
pair=(taskset -c 3 python3 -B tools/perf/volley.py "$work/base/duel" \
  "$work/gear/duel" "$work/seed" --pairs 6 --cadence-ms 90)
"${pair[@]}" --close --case 2,0,1040 --case 2,3,1040 > "$work/duels.csv"
"${pair[@]}" --nearby > "$work/nearby.csv"
CLASH_SEED_CHECKPOINT=1 "${pair[@]}" --nearby > "$work/table.csv"
pair=(taskset -c 3 python3 -B tools/perf/volley.py "$work/base/duel" \
  "$work/inventory/duel" "$work/seed" --pairs 6 --cadence-ms 90)
"${pair[@]}" --close --case 2,0,1040 > "$work/inventory-duel.csv"
CLASH_SEED_CHECKPOINT=1 "${pair[@]}" --nearby > "$work/inventory-table.csv"
for csv in "$work"/{duels,nearby,table,inventory-duel,inventory-table}.csv; do
  python3 -B tools/perf/volley-summary.py "$csv" --paired --budget
done
```

For an untimed check of the projected inventory and read counts use the [diagnostic patch](../tools/perf/gear-audit.patch) in a separate debug checkout. Count only entries between the replay's two feed markers.

```bash
git worktree add --detach "$work/audit" d5edc26
git -C "$work/audit" apply "$PWD/tools/perf/gear-audit.patch"
(
  cd "$work/audit"
  export CARGO_TARGET_DIR="$work/debug-build" CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
  cargo build --locked --offline -p duel --example perf-chain
  for case in chain nearby crossfire; do
    flags=()
    if [ "$case" != chain ]; then flags=("--$case"); fi
    CLASH_REPLAY_FEEDS=1 CLASH_REPLAY_SESSION=1 \
      "$CARGO_TARGET_DIR/debug/examples/perf-chain" "${flags[@]}" \
      2> "$work/$case.err"
    awk '/^feeds: start/{active=1} /^feeds: end/{active=0}
         active && /^gear /{n[$2]++; total[$2]+=$3; misses[$2]+=$4; kept[$2]+=$3*$4}
         END{for (k in n) print k, n[k], total[k], misses[k], kept[k]}' "$work/$case.err"
  done
)
git -C "$work/audit" apply -R "$PWD/tools/perf/gear-audit.patch"
git worktree remove "$work/audit"
```
