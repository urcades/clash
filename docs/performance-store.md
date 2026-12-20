# Why opening shots and follow-ups miss 50 ms

**Keep the current multiplayer server.** Five experiments preserved the recorded combat outcomes. The most promising change in fixed bystander replays was stopping a fragment search once a skid off armour is certain. It saved 9.9–11.2% in that fixture. In 32 local Shellshock matches it went the other way. The original server confirmed 155 of 192 triggers within 50 ms and the candidate confirmed 152. Pooled p95 rose from 144.3 to 173.8 ms. The changes stay on experimental branches.

The earlier [491 ms follow-up](performance-burst-cpu.md#a-half-second-delay-round-by-round) motivated this test. Here the worst confirmation took 346.1 ms, including 304.0 ms waiting for the handler. The two runs involved different fights. The lower maximum cannot be credited to an optimization.

## Where the delay starts

All 384 triggers received authoritative replies and the server reported no CPU quota throttles. **73 of the 77 late confirmations came in the first four rounds.** This explains how an otherwise responsive burst can start with an apparent freeze.

| Round | On time | Confirmation ms | Dispatch wait ms | Handler ms | Late with wait >50 ms | Late with submission plus handler >50 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 5/32 | 57.66 | 0.13 | 21.69 | 0 | 25 |
| 2 | 11/32 | 135.31 | 98.50 | 1.85 | 19 | 0 |
| 3 | 15/32 | 58.48 | 11.55 | 2.57 | 13 | 1 |
| 4 | 24/32 | 38.06 | 0.15 | 2.48 | 1 | 0 |
| 5–12 | 252/256 | 37.79 | 0.10 | 2.84 | 1 | 1 |

The [rounds](performance-store-rounds.csv) are linked by projectile ID. Times are separate medians across both builds. Dispatch wait runs from receipt of the trajectory to the start of the handler. Handler time ends when the response enters the send queue. Submission measures the time from trigger to sending the trajectory. The last two columns count late replies that exceeded 50 ms in the indicated intervals alone. The intervals omit part of delivery and use clocks on different threads. Only durations are combined.

1. The **opening shot** has little time to spare. Across all shots, flight and client scheduling used a median 34.43 ms. On 25 of 27 late opening shots, submission and the handler already exceeded the entire deadline. The first target to beat is roughly 16 ms for handling a hit on a fresh suit, before allowing for network time.
2. For **follow-ups**, the second handler took a median 1.85 ms. In 19 of 21 late second shots, dispatch wait alone exceeded 50 ms. A faster second hit calculation cannot recover that wait. The prior shot is still changing the arena.
3. Both builds met 50 ms on 126 of 128 **later shots** from round five onward. Reporting only a steady rate hides the trouble at the start.

Reproduce the breakdown with [round_budget.py](../tools/perf/round_budget.py). It keeps unanswered triggers in their original positions and in the total.

```bash
python3 -B tools/perf/round_budget.py docs/performance-store-rounds.csv
```

## Local Shellshock

[All attempts](performance-store-live.csv) used real WebSocket clients on the same Linux cloud machine. The target is 50 ms from the trigger to an authoritative projectile result, including misses. At 28.3 m the client normally submits the trajectory about 34 ms after the trigger. That leaves about 16 ms for everything else. Contact latency starts at submission. An acknowledgement that the gun fired is a separate event.

Each match starts from a fresh Yard seed with a 1.8 second warm-up, followed by twelve rounds at 90 ms intervals. The server uses CPUs 0 and 1. The clients use CPU 3. Each layout has four pairs with alternating order. Reference is `before` in the files and Skid is `after`.

- **Duel** has two players. **Bots** adds three bots.
- **Nearby** adds a stationary armoured bystander 2.13 m from the target, without bots.
- **Checkpoint** uses that same layout after a single Fold3 checkpoint before opening the save.

Times are milliseconds. First, Second and fragment counts are medians per match. The p95 columns use nearest rank over individual rounds from complete matches. The twelve rounds in a match are correlated. Four pairs give an indication of stalls and cannot establish a reliable production p95.

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Reference | 4/4 | 120.0 | 53.7 | 38.5 | 3/4 | 62.6 | 43/48 | 27.1 | 98.2 |
| Duel | Skid | 4/4 | 120.0 | 62.5 | 42.3 | 3/4 | 66.0 | 44/48 | 30.6 | 96.6 |
| Bots | Reference | 4/4 | 120.0 | 55.5 | 49.0 | 2/4 | 70.9 | 41/48 | 37.0 | 247.0 |
| Bots | Skid | 4/4 | 120.0 | 57.5 | 42.6 | 3/4 | 80.9 | 41/48 | 46.8 | 257.4 |
| Nearby | Reference | 4/4 | 270.0 | 54.3 | 157.8 | 0/4 | 126.4 | 38/48 | 92.5 | 200.2 |
| Nearby | Skid | 4/4 | 259.5 | 60.4 | 194.5 | 0/4 | 197.9 | 35/48 | 162.3 | 287.2 |
| Checkpoint | Reference | 4/4 | 239.5 | 68.6 | 230.1 | 0/4 | 217.5 | 33/48 | 182.6 | 247.7 |
| Checkpoint | Skid | 4/4 | 278.0 | 56.8 | 256.4 | 0/4 | 258.8 | 32/48 | 224.4 | 346.1 |

The bot layout's median second confirmation dropped from 49.0 to 42.6 ms, but the number of on-time results stayed at 41 of 48. The p95 increased by 10 ms. The two-player duels had one more on-time confirmation with Skid, despite a slower median opening and second shot. All four matched duels used more CPU for the first follow-up on Skid. With a nearby fighter on fresh saves, the median second confirmation rose from 157.8 to 194.5 ms.

### Pairs with matching burst counts

[The selection rule](../tools/perf/volley-summary.py) requires two 60-hit bursts on both sides of Duel and Bots. With the third player it requires four bursts on both sides with every fragment accounted for. This filters large differences in workload but does not keep the direction of every fragment or the injuries identical. Layouts with no qualifying pair are omitted here.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Reference | 4 | 120.0 | 53.7 | 38.5 | 3/4 | 62.6 | 43/48 | 27.1 | 98.2 |
| Duel | Skid | 4 | 120.0 | 62.5 | 42.3 | 3/4 | 66.0 | 44/48 | 30.6 | 96.6 |
| Bots | Reference | 2 | 120.0 | 58.2 | 41.2 | 2/2 | 52.4 | 22/24 | 17.3 | 63.9 |
| Bots | Skid | 2 | 120.0 | 52.2 | 38.3 | 2/2 | 51.4 | 22/24 | 15.9 | 52.9 |
| Nearby | Reference | 2 | 270.0 | 53.3 | 157.7 | 0/2 | 115.2 | 19/24 | 80.5 | 200.2 |
| Nearby | Skid | 2 | 260.5 | 60.4 | 194.5 | 0/2 | 173.1 | 17/24 | 138.9 | 216.0 |
| Checkpoint | Reference | 2 | 276.0 | 63.7 | 245.2 | 0/2 | 242.7 | 16/24 | 209.3 | 247.7 |
| Checkpoint | Skid | 2 | 278.0 | 60.3 | 300.0 | 0/2 | 261.9 | 15/24 | 227.1 | 346.1 |

In both matched fresh Nearby pairs the shortcut lost on the second round. The median paired increase was 36.8 ms, with 37.2 ms more time waiting for dispatch. Fixing the number of grenades still leaves variation from hit location and scheduling.

### The second shot's CPU budget

Start with the actual gap between the first and second triggers, add 50 ms and subtract the first shot's time to trajectory submission. The server has at most that much time to finish both primary impacts and the first follow-up. Compare it with the sum of those three CPU intervals on the session thread. This optimistic bound gives the server free network, scheduling and other work. A positive excess measures the amount of computation that must come off the serial path even under those conditions. The table uses medians calculated after subtracting the budget per match. It includes every complete match, regardless of burst count.

| Layout | Build | Samples | Budget ms | Serial CPU ms | Over budget | Excess ms | Minimum CPU cut |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Reference | 4 | 104.1 | 72.6 | 0 | -31.6 | 0.0 |
| Duel | Skid | 4 | 103.6 | 85.6 | 1 | -18.8 | 0.0 |
| Bots | Reference | 4 | 104.4 | 75.4 | 1 | -29.2 | 0.0 |
| Bots | Skid | 4 | 104.6 | 74.1 | 1 | -30.6 | 0.0 |
| Nearby | Reference | 4 | 105.0 | 194.7 | 4 | 89.2 | 44.5 |
| Nearby | Skid | 4 | 104.6 | 217.3 | 4 | 112.1 | 51.5 |
| Checkpoint | Reference | 4 | 103.9 | 241.5 | 4 | 136.3 | 56.4 |
| Checkpoint | Skid | 4 | 104.7 | 260.0 | 4 | 153.3 | 59.0 |

Every Nearby and Checkpoint match exceeded its CPU budget. Even on Reference, the median required reduction was **44.5% on fresh saves and 56.4% after a checkpoint**. Shaving a few percent off table lookups or a collision search cannot close that gap by itself.

The worst volley on Skid was Checkpoint pair 3. Projectile 9438734 received its primary reply in 64.0 ms from the trigger. Then its session spent 362.4 ms on follow-up work, including 263.3 ms of CPU and 98.6 ms runnable but waiting. Projectile 9438735 took 34.0 ms to reach submission, waited 304.0 ms, spent 7.6 ms in its handler and was confirmed at 346.1 ms. The wait overlaps the preceding follow-up. Adding those two intervals double counts the stall.

The two checkpointed pairs with four explosions on both sides slowed by a median 54.8 ms on shot two. They also took 20.4 ms more follow-up CPU. Four pairs per layout are too few to estimate a production tail. These tests cover local Shellshock with a scripted client. They do not measure Deathmatch, browser frame pacing, WAN delay or the deployed server.

## What to test next

- **Give first hits their own benchmark in a live server.** The same three isolated rifle cases take about 4–8 ms, while the live first handler takes 21.69 ms at the median. The scenes differ. Compare the same fresh Yard shot with and without active view subscribers, and measure writer acquisition, body and armour projection, derived view maintenance, publication and response serialization separately. Verify that the exact primary result and subscriber deltas agree.
- **Measure how much repeated work can actually be removed from a chain.** Count changed voxels, touched bones, rebuilt geometry and emitted rows per fragment in the live four-grenade case. Replay that exact sequence with the intervening updates intact. If most work is on unchanged regions, test invalidating only the affected bones or armour pieces. Check intermediate states and every impact in order. A speculative result must be discarded whenever the underlying pose, tissue or equipment changed.
- **Test the engine on a checkpoint-heavy workload before proposing upstream changes.** The lookup test is compelling in isolation. The live budget calls for an improvement across the whole sequence of strikes. Run the same save with several checkpoint tables, a limited cache and competing readers, then measure the effect on hit confirmations.

## Three changes to Fold3

Clash pins [Fold3 at 81cc070](https://github.com/flowercomputers/bog/tree/81cc0704ad7f4d69d1255e05b4145428697577b7) in [the game manifest](../game/Cargo.toml). The [staging tool](../tools/perf/fold3/stage.py) creates a disposable copy of that exact dependency for each build. Reference runs the unmodified code. The three patches are tested separately on [Seek](https://github.com/urcades/clash/tree/perf/clash-checkpoint-seek), [Single](https://github.com/urcades/clash/tree/perf/clash-single-run) and [Sorted](https://github.com/urcades/clash/tree/perf/clash-sorted-edits). The pinned engine, save format and durability policy stay unchanged in Clash.

- **Seek** adds a [small index to each cached checkpoint block](../tools/perf/fold3/checkpoint-seek.patch). Fold3 already binary searches for the block. Finding one key inside that block normally means reading every entry from the beginning until a match or a larger key. On the first cached read of a verified block with at least 256 bytes of data, record two 32-bit offsets for every eighth entry after the first. Binary search these keys, then decode from the last sampled key at or below the requested key. Also use this on a forward seek from the first entry. Adjacent reads can keep advancing normally. Skip the index if decoding fails or keys repeat or decrease. Charge the extra bytes to the cache on insertion, eviction and removal. Uncached compaction reads skip index construction.
- **Single** [simplifies transaction finalization](../tools/perf/fold3/single-run.patch). A settled run of edits already has a single net change per key in order. When there is only one run, Fold3 can reserve the output space once and copy its changes directly. Multiple runs still need merging because edits can cancel. Skip two memory accounting scans when settling would do nothing.
- **Sorted** [adds an ordered edit API](../tools/perf/fold3/sorted-edits.patch) and [uses it on tissue](../tools/perf/fold3/sorted-tissue.patch). Strike code already sorts voxel changes. For at least eight ordered edits without extra indexes or constraints, advance one snapshot cursor instead of restarting the search for every prior value. Check pending writes before the snapshot on every edit, including a repeat or a deletion. Fall back to the existing per-row calls otherwise. The forward cursor can encounter a damaged earlier block that an isolated lookup might skip. This needs further fault testing before a general API change.

Every strike still commits separately. The benchmarks retain the original order of blood loss, injury, damage to equipment and detonations. The [session](../game/src/session.rs) already queues the primary shot reply before [resolving grenades](../game/src/strike.rs). Letting the next shot bypass those explosions could judge it against armour that has just shattered or let an incapacitated player fire. This pass keeps the order authoritative.

### How often the game reads the same blocks

In a separate untimed diagnostic, [the audit patch](../tools/perf/fold3/seek-audit.patch) runs both searches on the same block and checks they return the same byte range or both miss. [These counts](performance-store-probes.csv) cover point lookups reaching a data block during combat. They exclude seeding, result verification, range scans and the cost of constructing the index. A found entry can be a deletion marker.

| Arena | Lookups | Blocks | Busiest block | Entries from start | Entries from index | Extra key comparisons |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chain | 26,877 | 105 | 7,380 | 1,541,163 | 113,779 | 127,277 |
| Nearby | 62,471 | 191 | 15,660 | 4,388,045 | 252,421 | 285,982 |
| Crossfire | 85,485 | 219 | 27,253 | 5,199,431 | 339,927 | 397,839 |

The two searches agreed on all 174,833 probes. Nearby visited 94.2% fewer entries. That percentage describes a single operation inside an explosion. It excludes most of the work behind a hit confirmation.

## Paired replays

The [comparison driver](../tools/perf/fold-feeds.py) rotates four release builds in four orders so each runs in each position and each follows every other build equally often. It discards one warm-up per build and case. Times are medians. Changes are medians of paired percentage differences from Reference. Wins count strictly faster comparisons. Comparing two columns of medians can give a different number. The patches run independently, so their effects cannot be added.

### Saves before and after a checkpoint

Each [timed replay](performance-store-disk.csv) uses a new save. **wal** has its original write-ahead log. **default** has one checkpoint with 4,096-byte blocks. Each row covers eight comparisons. Chain records 123 strikes, Nearby 285 and Crossfire 489. Time includes the primary attack, chain reaction and commits. Fixture setup, checkpoint creation, verification, bullet flight and networking are outside the clock.

| Arena | Save | Reference | Seek | Change | Wins | Single | Change | Wins | Sorted | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 81.0 | 82.4 | +0.8% | 3/8 | 79.1 | -1.1% | 6/8 | 84.1 | +0.1% | 4/8 |
| chain | default | 100.2 | 103.6 | -1.3% | 4/8 | 111.5 | +6.0% | 2/8 | 97.4 | -4.8% | 5/8 |
| nearby | wal | 163.2 | 156.5 | -3.5% | 5/8 | 155.1 | -5.2% | 5/8 | 156.3 | -6.4% | 5/8 |
| nearby | default | 210.3 | 219.4 | -3.7% | 5/8 | 201.2 | -3.8% | 7/8 | 204.2 | -4.6% | 6/8 |
| crossfire | wal | 335.0 | 336.7 | -4.1% | 5/8 | 319.1 | -4.9% | 7/8 | 373.0 | +4.8% | 4/8 |
| crossfire | default | 384.9 | 393.3 | +1.5% | 4/8 | 395.2 | +2.2% | 3/8 | 373.4 | -4.3% | 6/8 |

Sorted was the only change with faster median paired elapsed time on all three checkpointed fights, at 4.3–4.8%. It won 17 of 24 trials there. It slowed fresh Crossfire by 4.8%. Single improved fresh Crossfire by 4.9% yet cost 6.0% in checkpointed Chain. Seek saved 3.7% in paired checkpointed Nearby trials, with five wins in eight. The unpaired medians moved the other way, from 210.3 to 219.4 ms. Seek also appeared faster in several WAL comparisons where its new code never runs. Differences of this size deserve a repeat.

The CPU counters come from [Linux scheduler statistics](../game/examples/perf/timer.rs) sampled just outside the elapsed timer. Accounting can lag a scheduler tick. A short primary strike can show more CPU than elapsed time or record very little CPU. Prefer elapsed time for those small intervals.

**Thread CPU time in milliseconds**

| Arena | Save | Reference | Seek | Change | Wins | Single | Change | Wins | Sorted | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 80.3 | 81.5 | +0.6% | 3/8 | 78.4 | -1.0% | 6/8 | 83.5 | +0.1% | 4/8 |
| chain | default | 99.5 | 102.5 | -1.5% | 5/8 | 110.6 | +5.7% | 2/8 | 96.1 | -7.7% | 7/8 |
| nearby | wal | 161.3 | 155.1 | -3.7% | 5/8 | 153.4 | -5.4% | 5/8 | 154.7 | -6.2% | 5/8 |
| nearby | default | 208.5 | 200.2 | -3.9% | 5/8 | 199.5 | -3.7% | 7/8 | 202.5 | -4.7% | 6/8 |
| crossfire | wal | 326.3 | 333.5 | +0.3% | 4/8 | 316.0 | -3.7% | 6/8 | 354.9 | +7.2% | 4/8 |
| crossfire | default | 381.7 | 374.4 | -2.7% | 5/8 | 391.7 | +2.2% | 3/8 | 370.4 | -4.3% | 6/8 |

**Cache and final write-ahead log sizes in bytes after a checkpoint**

| Arena | Log, all builds | Reference cache | Seek cache | Single cache | Sorted cache |
| --- | ---: | ---: | ---: | ---: | ---: |
| chain | 308,542 | 587,605 | 607,285 | 587,605 | 587,605 |
| nearby | 650,599 | 989,383 | 1,022,423 | 989,383 | 989,383 |
| crossfire | 933,750 | 1,118,773 | 1,156,749 | 1,118,773 | 1,118,773 |

Seek uses about 3.3–3.4% more reported cache bytes in these saves. This counts block data and sampled offsets. It excludes allocator and object overhead. The new directory competes for space with other blocks, so a larger save with an already full cache may incur more evictions. No data blocks were cached in the WAL controls.

### Different poses and fragment patterns

The [in-memory comparison](performance-store-varied.csv) replays 16 seeds with a stationary nearby fighter and 16 with a different pose and motion. Each seed gets four measurements per build. Reduce those four times to one median before comparing builds. The four-burst rows select the most demanding chains. Time is elapsed milliseconds.

| Layout | Bursts | Reference | Seek | Change | Wins | Single | Change | Wins | Sorted | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | all | 150.6 | 152.5 | +0.8% | 7/16 | 148.8 | +0.3% | 7/16 | 152.6 | -0.3% | 8/16 |
| nearby | 4 | 155.4 | 157.8 | +0.8% | 4/10 | 165.2 | +0.8% | 3/10 | 161.2 | +1.9% | 4/10 |
| moving | all | 156.4 | 171.6 | +2.7% | 5/16 | 159.0 | -2.0% | 10/16 | 153.2 | -2.2% | 10/16 |
| moving | 4 | 158.0 | 173.6 | +3.1% | 4/14 | 161.4 | -1.2% | 8/14 | 156.8 | -2.0% | 8/14 |
| combined | all | 154.6 | 157.7 | +1.5% | 12/32 | 154.9 | -0.5% | 17/32 | 153.2 | -1.7% | 18/32 |
| combined | 4 | 156.4 | 162.3 | +2.7% | 8/24 | 162.3 | +0.2% | 11/24 | 159.1 | -0.3% | 12/24 |

Sorted won 18 of 32 cases overall but only 12 of the 24 four-burst examples. Single also had little effect on those heavy fights. Seek regressed by 1.5% overall even with no checkpointed data to read. Layout of the compiled code and variation in host load can move a result by a few percent.

### Two isolated costs

The [lookup test](../tools/perf/fold3/point.rs) checkpoints 8,192 evenly spaced keys and verifies every entry and gap before timing. Each [paired sample](performance-store-point.csv) times 65,536 lookups in a hot cache. The values below are nanoseconds per lookup. Each pair alternates which build runs first. One warm-up pair is excluded.

| Pattern | Reference | Seek | Change | Wins |
| --- | ---: | ---: | ---: | ---: |
| ascending | 477 | 275 | -43.3% | 12/12 |
| scattered | 520 | 294 | -42.8% | 12/12 |
| miss | 503 | 288 | -42.6% | 12/12 |

The [transaction test](../tools/perf/fold3/feeds.rs) has 68 tables. It times 1,000 complete in-memory writes after 50 warm-ups per sample and checks the materialized count, sum and source entries. The [raw samples](performance-store-writes.csv) use nanoseconds per write. The table uses microseconds.

| Changed tables | Tables with consumers | Reference | Seek | Change | Wins | Single | Change | Wins | Sorted | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 4 | 7.8 | 7.9 | +0.8% | 3/12 | 7.8 | -0.4% | 7/12 | 7.9 | +1.0% | 4/12 |
| 8 | 4 | 12.1 | 12.2 | -0.2% | 6/12 | 11.8 | -2.4% | 9/12 | 12.1 | -0.7% | 8/12 |
| 68 | 4 | 50.9 | 50.9 | -0.8% | 6/12 | 47.8 | -5.5% | 12/12 | 50.8 | -0.8% | 7/12 |
| 68 | 68 | 62.8 | 63.7 | +0.6% | 5/12 | 60.0 | -4.1% | 11/12 | 63.2 | +1.4% | 3/12 |

Seek cut hot lookup time by about 43% in every pattern. The reported cache grew from 204,800 to 212,792 bytes. Single improved every sample changing all 68 tables with four consumers. Changing one table saved less than 1% on the paired median. The write benchmark changes one row per table, so it cannot measure the ordered edit shortcut. Neither microbenchmark predicts the full combat cost.

## Changes in the game with the stock engine

These experiments use the original pinned Fold3. They answer a different question from the checkpoint test. Can the game do less work even in a brand new arena?

- [Suit](https://github.com/urcades/clash/tree/perf/clash-suit-ranges) groups consecutive worn item IDs. Each contiguous run needs only one range scan to place the armour. A gap starts another scan because the intervening ID could belong to another player. The code still checks each piece's thickness. It reserves room for the first layer before copying the body. This can help the primary hit and the first fragment on a given fighter. Later fragments already have a cache.
- [Skid](https://github.com/urcades/clash/tree/perf/clash-skid-stop) stops searching for later contacts when the first contact guarantees a skid off armour. On an eligible single-target fragment, finish a block of up to twelve time samples across both layers and every bone. Use the original sort rules to find the first hit, including any tie. If it is armour and the incidence is strictly below the skid threshold, only that hit is needed. Keep the complete trajectory and let the normal resolver apply the momentum rule, mark the plate and record the stopping time. The full scan remains available for other callers, including halted attacks. The extra check and changed loop order can slow fragments that penetrate.

The control is the game at [a5261d0](https://github.com/urcades/clash/commit/a5261d0). The original server library and first-impact example from 5c3b195 have identical game sources, crates, manifests and lockfile. The save benchmark uses the current replay code. The three builds rotate through all six permutations. [Primary hits](performance-store-app-primary.csv) use twelve comparisons on fresh power armour in three poses without grenades. [Disk replays](performance-store-app-disk.csv) use six comparisons. [Variable poses and fragment patterns](performance-store-app-varied.csv) use six repetitions per case, reduced to one median for each of 32 cases before comparing builds.

**Elapsed milliseconds**

| Case | Reference | Suit | Change | Wins | Skid | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.03 | 4.52 | +11.2% | 2/12 | 4.31 | +7.4% | 1/12 |
| stepping | 4.97 | 4.99 | +1.3% | 5/12 | 4.82 | -4.8% | 8/12 |
| turning | 7.86 | 7.58 | -3.0% | 7/12 | 7.58 | +1.3% | 5/12 |
| chain wal | 83.72 | 92.95 | +11.2% | 1/6 | 90.61 | +8.8% | 1/6 |
| chain default | 112.64 | 123.59 | -2.4% | 3/6 | 111.41 | -5.2% | 3/6 |
| nearby wal | 177.69 | 164.31 | -5.8% | 5/6 | 154.62 | -11.2% | 5/6 |
| nearby default | 219.02 | 213.64 | -5.0% | 4/6 | 202.79 | -9.9% | 5/6 |
| crossfire wal | 323.74 | 366.37 | +3.3% | 3/6 | 324.61 | +0.3% | 3/6 |
| crossfire default | 384.33 | 378.52 | -0.4% | 3/6 | 373.75 | -3.4% | 4/6 |
| nearby, all bursts | 153.37 | 154.08 | 0.0% | 8/16 | 151.22 | -2.5% | 10/16 |
| nearby, 4 bursts | 154.84 | 157.60 | -0.7% | 7/10 | 158.13 | -3.2% | 6/10 |
| moving, all bursts | 155.41 | 156.09 | +2.9% | 4/16 | 152.96 | -2.0% | 11/16 |
| moving, 4 bursts | 156.60 | 160.09 | +3.0% | 3/14 | 154.58 | -1.6% | 9/14 |
| both, all bursts | 154.10 | 154.74 | +2.3% | 12/32 | 152.96 | -2.1% | 21/32 |
| both, 4 bursts | 155.79 | 157.60 | +2.0% | 10/24 | 157.63 | -2.4% | 15/24 |

Skid was the strongest candidate in both versions of the fixed bystander fight. It reduced elapsed time by 11.2% on fresh saves and 9.9% after a checkpoint, winning five of six comparisons in each. One reference trial after checkpoint took 384.3 ms. Removing that entire pair still leaves four wins out of five. Across varying poses and seeds the advantage shrank to 2.1% in wall time and 2.4% in CPU, with 21 and 22 wins respectively. In the smaller fresh Chain test it slowed down by 8.8%. The standing primary control also slowed, even though that shot has no secondary fragments. This is why the live comparison includes ordinary two-player matches.

Suit helped both versions of fixed Nearby but slowed 20 of 32 cases in the broader sweep and lost ten of twelve standing primary comparisons. It is hard to justify reserving more memory for every armoured target on this evidence.

**Thread CPU milliseconds**

| Case | Reference | Suit | Change | Wins | Skid | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 6.66 | 6.03 | -4.6% | 7/12 | 6.21 | -0.3% | 6/12 |
| stepping | 7.81 | 6.49 | -11.6% | 8/12 | 6.94 | -6.5% | 7/12 |
| turning | 10.01 | 9.66 | +1.1% | 5/12 | 9.79 | +1.3% | 6/12 |
| chain wal | 82.96 | 92.10 | +11.2% | 1/6 | 89.77 | +8.8% | 1/6 |
| chain default | 111.69 | 122.62 | -2.4% | 3/6 | 110.57 | -5.1% | 3/6 |
| nearby wal | 175.91 | 162.24 | -6.0% | 5/6 | 153.13 | -11.1% | 5/6 |
| nearby default | 217.20 | 211.88 | -5.1% | 4/6 | 197.99 | -9.8% | 5/6 |
| crossfire wal | 320.54 | 303.35 | -6.8% | 4/6 | 321.61 | +0.3% | 3/6 |
| crossfire default | 381.14 | 375.31 | -0.4% | 3/6 | 370.61 | -3.4% | 4/6 |
| nearby, all bursts | 153.56 | 153.93 | +0.4% | 8/16 | 151.47 | -1.8% | 10/16 |
| nearby, 4 bursts | 155.34 | 157.83 | -0.6% | 7/10 | 158.65 | -2.6% | 6/10 |
| moving, all bursts | 155.64 | 156.76 | +1.8% | 3/16 | 150.28 | -3.1% | 12/16 |
| moving, 4 bursts | 156.78 | 157.96 | +2.6% | 2/14 | 152.42 | -3.1% | 10/14 |
| both, all bursts | 154.02 | 156.03 | +1.3% | 11/32 | 150.28 | -2.4% | 22/32 |
| both, 4 bursts | 156.02 | 157.83 | +0.9% | 9/24 | 156.80 | -2.9% | 16/24 |

## Correctness checks

- All five candidates and both references reproduced the ordered combat logs, transaction fingerprints and final state fingerprints for 64 replays per build. The 16,952 logged strikes comprise 1,907 in Chain, 3,881 in Nearby, 6,848 in Crossfire and 4,316 with movement. These checks cover the fields the replays record. They cannot prove equivalence for every possible fight.
- Fold3 passed 91 library tests for Seek and 90 for Single. Sorted passed 63 store tests and two integration tests covering 3,000 checkpointed rows, repeated edits, prior changes, rollback, constraints, alternate keys and subscriptions. The isolated engine tests used compatible cached dependencies with a regenerated test lock. Timed releases used the Clash lock with only the source of the two local Fold3 packages changed.
- The [suit tests](https://github.com/urcades/clash/commit/53656ac) compare grouped reads with individual pieces, including missing materials, gaps, repeated IDs, overlapping layers and the largest item ID. The targeted run passed 67 tests with 10 ignored. The [skid tests](https://github.com/urcades/clash/commit/9b253e9) compare full outcomes, cold and warm grids, an exact threshold, coincident armour, earlier flesh on another bone and a halt. That targeted run passed 76 with 11 ignored. These suites overlap.
- All 28 Python benchmark tests passed. The disk driver compares the ordered blow log and fingerprints before and after a checkpoint. It also checks seed storage statistics and final log length across builds within a storage mode. Equal lengths do not establish byte-for-byte identity.

## Reproduction

Use Linux, Bash, Python 3.11 or later, GNU patch, a fetched Cargo cache and the game assets. This run used Rust 1.93.1, Python 3.12 and Node 24. From the repository root on [the benchmark branch](https://github.com/urcades/clash/tree/perf/clash-store-commits), use fresh build directories. The script verifies the engine pin and stages all patches outside the checkout. Each directory gets a runnable release server. For just one server, run the staging and Cargo steps for its variant.

```bash
set -euo pipefail
work=$(mktemp -d)
build() {
  local d=$1
  local rel="$d/build/release"
  (cd "$d/project" && CARGO_TARGET_DIR="$d/build" cargo build --offline --locked \
    --release -p duel --lib --bin duel --example perf-chain --example perf-primary --example perf-seed)
  cp "$rel/duel" "$rel"/examples/perf-{chain,primary,seed} "$d/"
}
parity() {
  local d=$1
  for case in chain nearby crossfire moving; do
    case "$case" in
      chain) flags=(--sweep);;
      moving) flags=(--nearby --posed-sweep);;
      *) flags=("--$case" --sweep);;
    esac
    CLASH_REPLAY_SESSION=1 "$d/perf-chain" "${flags[@]}" \
      | grep -E '^(seed=|blow: )' > "$d/$case.txt"
    diff -q "$work/reference/$case.txt" "$d/$case.txt"
  done
}
for spec in reference=control guard=checkpoint-seek single=single-run sorted=sorted-edits; do
  d="$work/${spec%=*}"
  python3 -B tools/perf/fold3/stage.py "${spec#*=}" "$d"
  build "$d"
  parity "$d"
  deps="$d/build/release/deps"
  libs=("$deps"/libfold3-*.rlib)
  test "${#libs[@]}" = 1
  for cmd in feeds point; do
    rustc --edition=2024 -O -L dependency="$deps" --extern "fold3=${libs[0]}" \
      "tools/perf/fold3/$cmd.rs" -o "$d/$cmd"
  done
done

python3 -B tools/perf/fold3/stage.py seek-audit "$work/audit"
(cd "$work/audit/project" && CARGO_TARGET_DIR="$work/audit/build" cargo build \
  --offline --locked -p duel --example perf-chain)
python3 -B tools/perf/fold3/probes.py "$work/audit/build/debug/examples/perf-chain" > "$work/probes.csv"

driver=tools/perf/fold-feeds.py
args=("$work"/{reference,guard,single} --builds reference seek single --fourth sorted "$work/sorted")
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 4 > "$work/varied.csv" &
pid=$!
taskset -c 0 python3 -B "$driver" store "${args[@]}" --repeats 8 > "$work/disk.csv"
wait "$pid"
taskset -c 0 python3 -B tools/perf/fold3/point.py "$work"/{reference,guard}/point \
  --pairs 12 > "$work/point.csv"
taskset -c 0 python3 -B "$driver" writes "${args[@]}" --repeats 12 > "$work/writes.csv"
```

For the game experiments, fetch the linked branches first. Use the stock dependency in all three builds.

```bash
for spec in base=a5261d0 suit=53656ac skid=9b253e9; do
  d="$work/${spec%=*}"
  git worktree add --detach "$d/project" "${spec#*=}"
  build "$d"
  parity "$d"
done
args=("$work"/{base,suit,skid} --builds reference suit skid)
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 6 > "$work/app-varied.csv" &
pid=$!
taskset -c 0 python3 -B "$driver" primary "${args[@]}" --repeats 12 > "$work/app-primary.csv"
taskset -c 0 python3 -B "$driver" store "${args[@]}" --repeats 6 > "$work/app-store.csv"
wait "$pid"
```

For the server trials, use a free local port and adjust the CPU IDs as needed. The log next to each CSV gives one directory per match. Pass that directory to [round_trace.py](../tools/perf/round_trace.py) to inspect a single volley.

```bash
export CLASH_TRACE_ROUNDS=1 WARMUP_MS=1800 PORT=19951 SERVER_CPU=0,1 CLIENT_CPU=3
pair=(taskset -c 3 python3 -B tools/perf/volley.py "$work/base/duel" \
  "$work/skid/duel" "$work/reference/perf-seed" --pairs 4 --cadence-ms 90)
"${pair[@]}" --close --case 2,0,1040 --case 2,3,1040 > "$work/duels.csv" 2> "$work/duels.log"
"${pair[@]}" --nearby > "$work/nearby.csv" 2> "$work/nearby.log"
CLASH_SEED_CHECKPOINT=1 "${pair[@]}" --nearby > "$work/table.csv" 2> "$work/table.log"
for case in duels nearby table; do
  python3 -B tools/perf/volley-summary.py "$work/$case.csv" --budget
  python3 -B tools/perf/volley-summary.py "$work/$case.csv" --budget --paired
done
```
