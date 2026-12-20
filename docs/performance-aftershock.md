# Hit registration when another shot is still being processed

For the full branch, start with the [multiplayer performance review](performance-review.md). It separates the measured gains, rollout checks and remaining gap to 50 ms.

**Queued hit validation is more accurate. The game still misses the 50 ms deadline.** The final build removed 376 false rejections and 56 false acceptances in 2,860 controlled claims against a moving target. The same four-grenade simulation took 182.2 → 157.7 ms after preparing both releases as they would be on a connected server.

**Live results were mixed.** In eight matched two-grenade Shellshock pairs, both builds confirmed 82 of 96 rounds within 50 ms of the trigger. The p95 went from 73.7 to 69.3 ms, and median second confirmation went from 42.9 to 45.7 ms. With a nearby third player the median second confirmation fell from 228.2 to 179.9 ms across six pairs, still late every time. Only two pairs had four explosions on both sides. The slowest final confirmation in that layout took 263.7 ms.

Two comparisons answer different questions. The [first pass](performance-surge.md) shares body and gear projections through nested explosions. The live results below compare the original [944bc57](https://github.com/urcades/clash/commit/944bc57) with the complete set of changes at [547af1e](https://github.com/urcades/clash/commit/547af1e). The motion and simulation tests isolate the additional changes since [7e79fb1](https://github.com/urcades/clash/commit/7e79fb1).

The [next experiment and raw timings](https://github.com/urcades/clash/blob/perf/clash-impact/docs/performance-impact.md) trace each primary impact and separate the CPU cost of nested grenades. The two-grenade result improved, but second confirmations slowed with a nearby third player. Those changes remain on `perf/clash-impact`.

The [collision and armour experiment](https://github.com/urcades/clash/blob/perf/clash-deflection/docs/performance-deflection.md) compared this server with new fragment optimizations. The candidate met 50 ms on all eight matched two-grenade second shots, up from five. With an armoured bystander the median rose from 173.1 to 190.3 ms. Those gameplay changes remain separate. This branch includes the [timed seed comparison](../tools/perf/sweep.py) and [second-shot CPU budget](../tools/perf/volley-summary.py) used to check the result.

The [Fold3 experiment](performance-fold-feeds.md) tests two ways to avoid unnecessary table work during an explosion. It includes 54 local match attempts and traces a distinct cause of missing shots. Both engine changes remain optional.

The [per-round diagnostic](performance-round-trace.md) separates slow replies from refused triggers. It also describes the new buffered WebSocket reader and its read-count checks.

The [profile-guided build comparison](performance-pgo.md) improved held-out combat replays by 17.9% but opening confirmations slowed in live duels. It includes a reproducible optional build and 40 local match attempts.

The [collision and fracture experiments](https://github.com/urcades/clash/blob/perf/clash-burst-reuse/docs/performance-burst-reuse.md) cut median paired replay times by less than 1% across changing poses and fragment patterns. In 54 local Shellshock attempts all 18 follow-up shots with an armoured bystander missed 50 ms. Both combat changes remain experimental. The comparison tool now accepts custom build names.

The [Fold3 checkpoint comparison](performance-checkpoint.md) found that an identical bystander replay slowed from 166.8 to 216.3 ms after one checkpoint. Armour preparation slowed in all 12 additional timed pairs. This branch adds the disk replay to measure the cost in future changes. Database defaults remain unchanged.

The [inventory and armour study](https://github.com/urcades/clash/blob/perf/clash-gear/docs/performance-equipment.md) reduced inventory point reads from 20,551 to 732 in a controlled bystander fight. It includes 72 local multiplayer attempts. In a [504 ms baseline reply](https://github.com/urcades/clash/blob/perf/clash-gear/docs/performance-equipment.md#a-504-ms-confirmation-on-base), the next contact waited 463 ms for dispatch and needed just 6 ms in its own handler. An incomplete volley also had a [394 ms reply](https://github.com/urcades/clash/blob/perf/clash-gear/docs/performance-equipment.md#a-394-ms-confirmation-in-an-incomplete-volley). The changes remain experimental because live responses did not consistently improve. This branch includes the new `disk` mode for [the comparison tool](../tools/perf/fold-feeds.py) and the optional `CLASH_SEED_CHECKPOINT=1` switch for [Shellshock tests](../tools/perf/shellshock.sh).

The [strike timing study](https://github.com/urcades/clash/blob/perf/clash-damage-timing/docs/performance-damage.md) separates pressure, fragment impacts and the work of applying each injury. In three checkpointed matches with a third fighter, the fragment phase alone consumed 194–217 ms. The available time from the first impact to the second shot's deadline was about 106 ms. The [round trace](../tools/perf/round_trace.py) now joins contact dispatch waits to projectile IDs, including in a volley with a rejected trigger. The [comparison tool](../tools/perf/fold-feeds.py) can balance four offline builds in four trials.

The [storage and hit registration study](performance-store.md) compares three Fold3 changes and two combat changes. Across 384 local triggers, 73 of 77 late confirmations came in the first four rounds. The opening handler took a median 21.69 ms. The second shot waited 98.50 ms to start and needed only 1.85 ms in the handler. The [round budget tool](../tools/perf/round_budget.py) separates these costs. The experimental server changes remain off by default.

The [next 420 triggers](performance-chain-cost.md) include a 456 ms confirmation that waited 417 ms for dispatch. All 16 second shots with an armoured bystander missed the deadline. An x86-64-v3 build improved paired grenade replays by 5.0% but confirmed fewer shots in time across complete local matches. The portable server remains the default. This pass adds a HUD notice for shots rejected because the player flinched, a [serial CPU budget model](../tools/perf/serial_budget.py) and a [Fold3 publication benchmark](../tools/perf/publication.py).

## Queued shots against moving targets

The [session](../game/src/session.rs) records when the command arrived. If the attacker is still resolving a detonation, the target's session can continue committing movement. The [hit validator](../game/src/dm.rs) checks the path up to the original receipt time. Previously the movement store discarded all but the newest half second. At a 450 ms rewind, just 50 ms of queueing could start erasing the evidence. With enough delay the entire stored path lay in the future. Clamping to the earliest surviving pose could reject a location the target had occupied or accept one it had only reached **after** the shot.

The [motion store](../game/src/motion.rs) now retains up to one additional second of history for these checks. The ordinary window remains 500 ms. The validator looks up the original window in one Fold3 snapshot. At most one later report can interpolate the final point up to the time of receipt. A later server correction or a gap longer than the normal window cannot provide that interpolation. A respawn clears the old path. The session also checks the target’s current life start time under the match lock in case the motion store has yet to process the reset. A history containing only later reports no longer validates a hit. An unseen body keeps the existing policy.

The configured rewind, network allowance, hit tolerance and velocity calculations are unchanged. At a 33 ms reporting interval the store retains 46 rows per moving fighter instead of 16. A six-player memory test checks both the public window and the retained count. The extra history is bounded. Queue delays over a second, very sparse reports and updates still awaiting commit can leave a gap.

### Controlled validation

The [test program](../game/examples/perf-rewind.rs) moves one target along a straight line at 10 m/s, recording a pose every 25 ms. It reaches 5 m when the request arrives. The shooter claims 65 positions from 0 to 16 m at 250 mm intervals, at round-trip times of 0, 100, 200 and 250 ms. The expected path starts 100 ms of interpolation plus the round trip plus 100 ms before receipt, subject to the 450 ms cap. Add 500 mm of slack at each end. That gives 74 valid and 186 invalid claims at each delay. The test advances the target's history without changing receipt time. Both builds agree with the expected path at zero delay.

[Results by delay](performance-aftershock-rewind.csv) count errors among deliberately constructed claims. These proportions do not estimate the frequency of errors in play. The test isolates pose validation. A successful check does not guarantee a hit or an injury.

| Queue ms | Valid | Invalid | Old false rejects | Old false accepts | New false rejects | New false accepts |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 74 | 186 | 0 | 0 | 0 | 0 |
| 50 | 74 | 186 | 0 | 0 | 0 | 0 |
| 100 | 74 | 186 | 2 | 0 | 0 | 0 |
| 200 | 74 | 186 | 10 | 0 | 0 | 0 |
| 250 | 74 | 186 | 16 | 0 | 0 | 0 |
| 350 | 74 | 186 | 30 | 0 | 0 | 0 |
| 450 | 74 | 186 | 46 | 0 | 0 | 0 |
| 500 | 74 | 186 | 54 | 0 | 0 | 0 |
| 600 | 74 | 186 | 70 | 16 | 0 | 0 |
| 750 | 74 | 186 | 74 | 20 | 0 | 0 |
| 1000 | 74 | 186 | 74 | 20 | 0 | 0 |

All 814 valid and 2,046 invalid claims were judged correctly on the updated server. The earlier build rejected 376 valid claims and accepted 56 invalid ones. At 350 ms of queueing it lost 30 of 74 valid claims. At 600 ms it also accepted 16 positions outside the allowed path. These are deterministic decisions, so repeated runs verify the same set of 2,860 cases.

[Six pairs of 2,000 checks](performance-aftershock-checks.csv) timed the ordinary case with no queue and a full history. The median of run medians was 2.16 → 2.12 µs. The median of run p95s was 2.31 → 2.25 µs. This measures the validation call against one target. It excludes the motion writer, storage overhead, projectile handling and network delivery. The practical benefit is more accurate validation when a shot has to wait.

## Reducing pressure-sweep work

A blast pushes a wide slab across the body. The [contact search](../game/src/strike.rs) divides its span into small pieces to find candidate cells on each bone. The exact intersection test uses the whole segment, so a cell just examined in another piece of the same segment has the same answer, even on a miss. At a wide radius, adjacent pieces can overlap across an entire bone.

The new scan subtracts the preceding piece's clipped box in the same x, y, z traversal order. It starts over for every instant, bone, layer and pass. When the largest search radius is smaller than four voxel widths, the compiler specializes away the tracking. The [regression tests](../game/src/strike.rs) compare 90 ordered box differences and seven sweeps against an unpruned scan, including rotated paths, grazing hits and a near miss.

### Fixed simulation tests

[Paired replays](performance-aftershock-replays.csv) isolate the second pass using the same injuries, event ordering and state checks as before. The nearby replay prepares the default body weight before the first impact, as the live server does on connection. The other fixtures keep their original setup.

| Replay | Median ms | Change | Faster pairs | Thread CPU ms | CPU wins | Runnable wait ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.40 → 4.17 | -5.4% | 6/9 | – | – | – |
| stepping | 5.00 → 4.66 | -6.8% | 6/9 | – | – | – |
| turning | 7.58 → 7.44 | -1.8% | 5/9 | – | – | – |
| bare | 49.81 → 48.05 | -3.5% | 7/9 | – | – | – |
| power | 63.13 → 69.64 | +10.3% | 3/9 | – | – | – |
| chain | 93.92 → 88.38 | -5.9% | 6/11 | 93.38 → 89.26 | 6/11 | 1.41 → 1.30 |
| crossfire | 349.01 → 326.39 | -6.5% | 8/11 | 345.30 → 321.63 | 8/11 | 5.12 → 5.00 |
| nearby | 184.53 → 174.17 | -5.6% | 10/15 | 183.74 → 175.30 | 11/15 | 2.83 → 2.86 |

The pressure change reduced median wall time for all three chains by 5.6–6.5%. The two-grenade case only won six of eleven pairs. The single burst against power armour got **10.3% slower** in nine pairs. That workload has 60 fragments and no pressure sweep, so the pruning itself does not run. The first sample cannot separate an effect on the shared thin-projectile path from scheduling noise.

### Separating first use from the cost of an impact

The [nearby controls](performance-aftershock-controls.csv) answer two questions. The first row runs **the same intermediate binary** twice. One invocation generates the default sculpt inside the strike and the other has initialized it before starting the timer. The second row compares the original release against the complete change with that same initialization on both sides.

| Nearby comparison | Median ms | Change | Faster pairs | Thread CPU ms | CPU wins | Runnable wait ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Cold → prepared, same build | 295.45 → 177.82 | -39.8% | 9/9 | 294.31 → 176.31 | 9/9 | 2.70 → 2.64 |
| Original → final, prepared | 182.21 → 157.71 | -13.4% | 10/13 | 181.51 → 156.72 | 10/13 | 2.51 → 2.49 |

The first row shifts about 118 ms of setup across the timing boundary. The live server already pays that cost before receiving inputs. **The comparable reduction in the second row is 24.5 ms.** This is a local simulation result for one fixed seed. It excludes socket work, other client subscriptions, terrain and gear variation, competing bot activity and projectile flight.

### Checking the single-burst result

I added the same Linux thread counters to the other [replay timers](../game/examples/perf/timer.rs) and [repeated the comparison](performance-aftershock-diagnostic.csv) against the same two release libraries. Each program samples the scheduler immediately outside the elapsed-time interval. Thread counters can lag a scheduler tick, especially on short hits. Three connected nearby pairs check that the new timing code also handles the larger case.

| Replay | Median ms | Change | Faster pairs | Thread CPU ms | CPU wins | Runnable wait ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.80 → 4.63 | -3.5% | 7/11 | 6.47 → 6.97 | 4/11 | 0.06 → 0.06 |
| stepping | 4.82 → 4.87 | +1.0% | 5/11 | 6.82 → 6.96 | 6/11 | 0.03 → 0.03 |
| turning | 7.85 → 7.84 | -0.1% | 5/11 | 9.64 → 10.46 | 3/11 | 0.03 → 0.03 |
| bare | 50.91 → 49.05 | -3.7% | 13/25 | 51.88 → 50.62 | 13/25 | 0.58 → 0.61 |
| power | 63.90 → 62.21 | -2.6% | 13/25 | 65.72 → 63.85 | 13/25 | 0.63 → 0.61 |
| nearby | 355.78 → 164.47 | -53.8% | 3/3 | 282.81 → 162.74 | 3/3 | 74.39 → 2.61 |

The 10.3% slowdown did not repeat. Both single-burst cases won only 13 of 25 pairs in the follow-up. Treat the changes on those workloads as inconclusive. The three diagnostic nearby runs are particularly noisy. Two of the intermediate runs spent over 70 ms runnable, and their CPU time varied from 191 to 391 ms. Use the longer prepared comparisons above to estimate the effect on explosions. On short rifle impacts CPU counters can include time from before the interval and exceed elapsed time.

## Live Shellshock with all changes

The [raw trials](performance-aftershock-final.csv) use the same [28.3 m setup and timing definitions](performance-surge.md#what-the-measurements-mean) as the first pass. A new server runs on logical CPUs 0 and 1, with clients on CPU 3. Each sends poses, one fires 12 rounds at a requested 90 ms interval. Arrows compare the original release to the final one. Timings are in milliseconds. Confirmation starts at the trigger and includes roughly 34 ms of projectile flight. Contact starts after flight. Both end when the client receives the authoritative trajectory result. This measures local WebSocket delivery, with no browser render or Internet transit time.

### Workloads matched within each pair

The first row requires four explosions per side, with potentially different numbers of fragments. The other rows require exactly two 60-hit bursts per side. A group is omitted if it has no qualifying pairs.

| Trial | Pairs | Fragment hits | First contact | First from trigger | Second contact | Second from trigger | Second ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 2 | 239.0 → 273.5 | 26.3 → 33.4 | 60.6 → 68.9 | 194.5 → 207.0 | 228.8 → 241.7 | 0/2 → 0/2 | 221.1 → 219.6 | 17/24 → 17/24 |
| Two players | 5 | 120.0 → 120.0 | 27.0 → 24.1 | 62.3 → 59.0 | 6.5 → 16.7 | 41.2 → 52.1 | 4/5 → 2/5 | 73.7 → 65.9 | 50/60 → 49/60 |
| Two players + 3 bots | 3 | 120.0 → 120.0 | 16.0 → 14.3 | 50.9 → 48.3 | 11.4 → 3.1 | 45.3 → 36.9 | 2/3 → 2/3 | 54.3 → 90.7 | 32/36 → 33/36 |

| Trial | Pairs | Follow-up | Follow-up CPU | Runnable wait | Second fire dispatch | Second contact dispatch | Second handler |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 2 | 257.0 → 258.1 | 237.0 → 227.0 | 20.1 → 28.5 | 226.3 → 239.6 | 192.6 → 205.1 | 1.6 → 1.4 |
| Two players | 5 | 72.5 → 72.7 | 62.8 → 60.5 | 7.0 → 10.8 | 39.2 → 49.0 | 4.7 → 14.2 | 1.5 → 2.3 |
| Two players + 3 bots | 3 | 76.0 → 70.9 | 63.8 → 63.2 | 14.2 → 14.3 | 42.5 → 32.7 | 9.5 → 1.1 | 2.2 → 1.8 |

The median second confirmation improved with three bots and worsened with two players alone. Four of the eight two-grenade pairs improved. In the earlier comparison, the initial patch won eight of nine pairs. The difference between these separate experiments includes a substantial shift in the original server's timing. Its median second confirmation was 53.7 ms in the first trial and 42.9 ms here. The samples do not establish that the additional changes caused a regression or a consistent benefit. Fixed replays isolate the simulation changes more cleanly.

### Deadlines in the eight two-grenade pairs

Subtracting the measured dispatch delay on each individual shot estimates which ones could meet 50 ms with immediate service, holding all else fixed. It does not measure the result of a scheduler change. The per-position columns show medians except for the counts and p95. With only eight shots, the p95 on the first two rows is the maximum.

| Rounds | Replies per build | Missed 50 ms | Still late after subtracting dispatch | Flight and client scheduling | Dispatch | Handler | Handler CPU | Runnable wait | From trigger p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 8 | 7 → 6 | 7 → 6 | 34.7 → 34.8 | 0.1 → 0.1 | 20.3 → 17.5 | 17.0 → 15.8 | 2.5 → 1.2 | 97.0 → 79.8 |
| Second | 8 | 2 → 4 | 0 → 0 | 34.3 → 34.5 | 6.6 → 7.6 | 1.7 → 2.1 | 1.6 → 2.0 | 0.0 → 0.1 | 97.7 → 132.1 |
| 3–12 | 80 | 5 → 4 | 5 → 4 | 34.6 → 34.2 | 0.1 → 0.1 | 3.3 → 3.1 | 3.1 → 2.8 | 0.3 → 0.3 | 62.9 → 49.9 |

The first handler alone takes 17.5 ms at the median, while the projectile and client use another 34.8 ms. Six first shots in eight were late on the final build. For the second shot, four missed and all four would fit if the dispatch wait disappeared. The largest matched delay came from bot pair 5. At 132.1 ms from the trigger it spent 87.1 ms waiting to start and 7.6 ms in the contact handler. The preceding shot spent 166.7 ms resolving secondary work, including 114.7 ms of CPU and 51.0 ms waiting to run.

Across all 96 shots per release the post-flight contact p95 was 38.8 → 35.0 ms and the count of contacts within 50 ms rose from 92 to 94. The final ten rounds of each volley met the trigger deadline 76 times out of 80 on the final build. Pooled rounds are correlated, so these counts describe the test sample.

### Every complete volley

| Trial | Completed | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger | Slowest confirmation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 6/6 → 6/6 | 220.4 → 174.9 | 186.8 → 143.0 | 60/72 → 62/72 | 221.9 → 176.9 | 51/72 → 54/72 | 241.5 → 263.7 |
| Two players | 5/5 → 5/5 | 36.9 → 35.4 | 38.8 → 31.0 | 57/60 → 60/60 | 73.7 → 65.9 | 50/60 → 49/60 | 101.4 → 79.8 |
| Two players + 3 bots | 4/5 → 4/5 | 43.4 → 41.3 | 19.8 → 21.5 | 47/48 → 46/48 | 54.3 → 55.6 | 43/48 → 44/48 | 93.5 → 132.1 |

Of 32 attempts, 30 completed. A bot match on each build lacked the expected rifle at warm-up. The raw file retains those attempts. No complete run recorded CPU quota throttling. The p95 columns pool all rounds from complete volleys using nearest rank.

All six bystander pairs completed. The second shot improved in four pairs and the median fell from 228.2 to 179.9 ms. **Every second shot on both releases missed 50 ms.** The median went the other way in the two pairs that triggered four explosions on both sides. Pair 5 improved from 236.6 to 219.6 ms, while pair 6 worsened from 221.1 to 263.7 ms. The final build had more fragments in both pairs. The sample is too small to establish an improvement in four-explosion latency.

On the final build, bystander pair 6 triggered 273 fragment strikes. The first handler spent 284.9 ms finishing its work, with 247.2 ms on CPU and 37.1 ms runnable. The second hit spent 227.1 ms waiting and 1.4 ms in its own handler. The next two confirmations took 176.9 and 88.7 ms from the trigger. Round 5 recovered to 38.2 ms. These are new local fights. Comparing the 263.7 ms spike directly with the original 495.8 ms trace would conflate different fragment seeds, injuries and scheduling.

### How much work needs to leave the critical path?

For each volley, use the time between the first and second trigger plus 50 ms, then subtract the delay from the first trigger to trajectory submission. This is an optimistic budget for all serial work from submission of shot 1 to confirmation of shot 2. Count only the first primary handler's CPU, its follow-up CPU and the second primary handler's CPU. This assumes zero queue overhead, zero wait for a core, zero delivery cost and no time spent accepting the second trigger.

| All bystander runs | Median budget | Median CPU | Runs over budget on CPU alone | Median excess per run |
| --- | ---: | ---: | ---: | ---: |
| Original | 104.9 ms | 248.4 ms | 6/6 | 143.1 ms |
| Final | 104.2 ms | 206.2 ms | 6/6 | 100.6 ms |

The median of the individual cuts needed on the final build is about **49% of this CPU work**. Removing contention alone cannot solve these stalls. That is a rough target for work to avoid or safely parallelize. The calculation assumes a single session thread and negligible transport delay. Scheduler counters can lag by a tick, and the required cut will vary with injuries.

## Verification

Release builds and the locked Rust check passed. The final build passed **324 distinct selected Rust tests**. These include a delayed claim after respawn, an irregular sequence of movement reports, interpolation, the bounded six-player motion store, pressure contacts, grenades, falls, weapons, tissue separation and injuries. Three ignored probes in the final selection were skipped. The full workspace suite was not run.

Two [previously recorded checks](performance-burst.md#correctness-checks-and-exceptions) failed in a broader run during compilation. The spawn-heat test measures decay across a restart. It passed alone on the final binary and is included in the 324. The kill-credit test still fails. Its self-inflicted death names the victim as the attacker, so the code credits the last other fighter beyond five seconds. I linked the same call against the original release and got the same result, `Some(2)` where the fixture expects `None`. No scoring code, assertion or tolerance was changed.

The four 16-seed sweeps matched the original build on all selected state and event fingerprints. All 16,952 combat log entries matched in order, including moving targets. These compare already admitted strikes. The deliberate change to admitting queued claims is tested separately above. The server embeds the same browser WebAssembly and scripts. The live matches here cover Shellshock only. The movement replay uses the shared Deathmatch check, with no full live Deathmatch or production latency measurement.

## Next measurements toward 50 ms

1. **Measure the first 16 ms after flight.** Log setup, contact, injuries and commit for every benchmarked primary hit by round ID. The existing 25 ms slow-strike threshold misses many first hits that already exhaust the budget. Separate a new session, a warmed miss and a repeated hit on damaged armour. The 118 ms default sculpt cost in the standalone fixture is accounted for separately.
2. **Count time by actual injury and explosion.** Give each detonation a parent ID and record exclusive thread CPU for its pressure blows, fragments, debris and place edits. Compare surface ricochets, penetrations and large separations. Matching only the count of explosions obscures the difference between a few marks on intact armour and thousands of detached cells.
3. **Prototype parallel work only on an immutable snapshot.** A candidate is the geometric search for the fragment rays hitting a single body. Keep selection in the original order and measure the fraction of the whole chain this can save before building a worker pool. A nested blast can remove equipment or tissue from the next target. Retain the existing order of injury decisions, gun drops and Fold3 commits. Replaying a trigger against a body before its earlier injuries have settled can give the wrong result.
4. **Run a real network and browser test.** Measure trigger to first visible feedback, authoritative result and any correction, independently. Include moving targets, packet jitter, respawns and live Deathmatch. A fast trigger receipt alone cannot establish that a shot landed. Longer shots can spend more than 50 ms in flight under the current physical model.

## Reproducing the tests

Use separate checkouts of [944bc57](https://github.com/urcades/clash/commit/944bc57), [7e79fb1](https://github.com/urcades/clash/commit/7e79fb1) and [547af1e](https://github.com/urcades/clash/commit/547af1e) as `BASE`, `MID` and `FINAL`. The test machine ran Linux, Rust 1.93.1 and Node 24.24.0. Run from the final checkout. Adjust the local port and CPU IDs for your machine. Run the timings sequentially once compilation has finished.

```bash
work=$(mktemp -d)
for tree in "$BASE" "$MID" "$FINAL"; do
  (cd "$tree" && cargo build --locked --release -p duel --lib --bin duel \
    --example perf-primary --example perf-fragments)
done
base="$BASE/target/release"
mid="$MID/target/release"
final="$FINAL/target/release"
fixture() {
  rustc --edition=2024 -O -L dependency="$1/deps" --extern duel="$1/libduel.rlib" \
    "$FINAL/game/examples/perf-$2.rs" -o "$work/$3"
}
fixture "$base" chain base
fixture "$mid" chain mid
fixture "$final" chain final
fixture "$mid" rewind old-check
fixture "$final" rewind new-check
fixture "$base" seed seed
for i in {0..6}; do
  order=(old-check new-check)
  if ((i%2)); then order=(new-check old-check); fi
  for b in "${order[@]}"; do
    taskset -c 0 "$work/$b" "$work/$b-$i"
  done
done
compare() {
  taskset -c 0 node tools/perf/fragments.mjs "$@"
}
compare "$mid/examples/perf-primary" "$final/examples/perf-primary" 9
compare "$mid/examples/perf-fragments" "$final/examples/perf-fragments" 9
chain() {
  CLASH_REPLAY_SCHED=1 compare "$@"
}
chain "$work/mid" "$work/final" 11
chain "$work/mid" "$work/final" 11 --crossfire
cat > "$work/warm" <<'WARM'
#!/bin/bash
CLASH_REPLAY_SESSION=1 exec "$(dirname "$0")/mid" "$@"
WARM
chmod +x "$work/warm"
chain "$work/mid" "$work/warm" 9 --nearby
CLASH_REPLAY_SESSION=1 chain "$work/mid" "$work/final" 15 --nearby
CLASH_REPLAY_SESSION=1 chain "$work/base" "$work/final" 13 --nearby

volley() {
  WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$base/duel" "$final/duel" "$work/seed" \
    --cadence-ms 90 "$@"
}
volley --pairs 6 --nearby > "$work/nearby.csv"
volley --pairs 5 --case 2,0,1040 --case 2,3,1040 --close > "$work/pairs.csv"
python3 tools/perf/volley-summary.py docs/performance-aftershock-final.csv
python3 tools/perf/volley-summary.py --paired docs/performance-aftershock-final.csv
```

The summary commands also accept either new volley file. Use the [four seed sweeps](performance-surge.md#how-to-repeat-the-tests) with the original and final libraries to check the event fingerprints and combat logs.

For the additional CPU diagnostics, use the examples at [e1ba844](https://github.com/urcades/clash/commit/e1ba844) as `DIAG` with the same `mid`, `final` and `work` variables from the earlier commands. This later revision only changes the replay programs and the explanation of the counters in the comparison script.

```bash
diag() {
  local name=$1
  shift
  for build in mid final; do
    local lib="${!build}"
    rustc --edition=2024 -O -L dependency="$lib/deps" --extern duel="$lib/libduel.rlib" \
      "$DIAG/game/examples/perf-$name.rs" -o "$work/$build-$name"
  done
  CLASH_REPLAY_SCHED=1 compare "$work/mid-$name" "$work/final-$name" "$@"
}
CLASH_REPLAY_SESSION=1 diag chain 3 --nearby
diag primary 11
diag fragments 25
```
