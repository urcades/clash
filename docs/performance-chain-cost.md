# What held up the next shot for 417 ms

**Keep the portable server.** Compiling for x86-64-v3 cut the median paired replay time by 5.0% across 32 combinations of pose and grenade pattern. In 34 complete local Shellshock matches, the portable server confirmed 163 of 204 triggers within 50 ms. The CPU-specific server confirmed 159 of 204. Its pooled p95 improved from 200.0 to 175.9 ms, but its second confirmation was slower in every matched two-player duel. The most severe stall was on the portable server.

**A nearby fighter makes the queue the decisive problem.** With a third fighter beside the target and no bots, all 16 second shots missed 50 ms. At the median, they spent 190.62 ms waiting for dispatch and 2.18 ms in their own handler. In the slowest example, the previous shot's secondary effects used 368.63 ms of CPU on the same session. That mechanism also explains the [earlier 491 ms delay](performance-burst-cpu.md#a-half-second-delay-round-by-round). Different fights prevent a direct comparison of the two maxima.

This pass adds a [player-facing explanation for flinched shots](performance-chain-cost.md#why-a-shot-can-disappear), a [CPU budget model](performance-chain-cost.md#what-if-cpu-time-fell-by-half) and a [Fold3 publication probe](performance-chain-cost.md#does-queuing-the-arena-feeds-explain-the-stall). The three performance candidates remain experiments. No production changes were made.

## Local Shellshock matches

[All attempts](performance-chain-cost-live.csv) ran with real WebSockets on one Linux machine. The script schedules 12 triggers per match, 90 ms apart, after a 1.8 second warm-up. Each layout alternated server order over four pairs. We added two more alternating pairs in Bots after a warm-up failure. Clients used CPU 3 and the server had CPUs 0 and 1. Duel has two players. Bots adds three bots. Nearby has three players, including an armoured fighter 2.13 m from the target, and no bots. Checkpoint uses the same layout after a single Fold3 checkpoint. Each match starts from a fresh copy of its Yard fixture. The CSV labels are `before` for the portable server and `after` for V3. The machine was shared. Short client test runs and build cache cleanup overlapped some matches, so individual tails can include host contention.

The authoritative confirmation runs from trigger to projectile result, including misses. Contact latency starts at trajectory submission. First and Second are median confirmations in milliseconds. Fragment hits are medians per match. P95 uses nearest rank over individual rounds in complete matches. The 12 rounds within a match are correlated, and grenade directions depend on the time of the strike. Small samples can expose a stall but cannot establish production percentiles. Browser rendering, the route to production and live Deathmatch are outside this test.

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 4/4 | 120.0 | 60.1 | 39.1 | 3/4 | 62.7 | 44/48 | 28.5 | 75.8 |
| Duel | v3 | 4/4 | 120.0 | 66.1 | 56.6 | 2/4 | 99.5 | 39/48 | 62.2 | 143.7 |
| Bots | base | 5/6 | 120.0 | 53.8 | 37.5 | 3/5 | 54.4 | 53/60 | 19.4 | 113.9 |
| Bots | v3 | 5/6 | 120.0 | 56.5 | 43.5 | 4/5 | 56.5 | 55/60 | 21.4 | 66.3 |
| Nearby | base | 4/4 | 271.5 | 54.2 | 206.6 | 0/4 | 192.1 | 36/48 | 157.6 | 234.0 |
| Nearby | v3 | 4/4 | 238.5 | 68.7 | 173.7 | 0/4 | 154.4 | 37/48 | 120.5 | 211.7 |
| Checkpoint | base | 4/4 | 207.5 | 76.9 | 292.2 | 0/4 | 295.3 | 30/48 | 260.6 | 456.0 |
| Checkpoint | v3 | 4/4 | 242.5 | 76.7 | 343.5 | 0/4 | 341.9 | 28/48 | 308.2 | 345.1 |

Thirty-four of 36 match attempts finished all 12 shots. No CPU quota throttles were recorded in the complete matches. The portable server's first bot trial ended before firing. A bot struck the shooter during warm-up, the client found no rifle and the server recorded zero triggers. In V3 bot pair 4, eight of 12 triggers received projectile confirmations. Both attempts remain in the match CSV. The tables comparing complete matches exclude both. The per-round analysis below includes every observed trigger.

The fresh Nearby second confirmation fell from 206.6 to 173.7 ms, but the median fragment counts also fell from 271.5 to 238.5. After a checkpoint the median second confirmation rose from 292.2 to 343.5 ms. **None cleared the target.** The same starting layout can produce different fights.

### Comparisons with matching burst counts

The [filter](../tools/perf/volley-summary.py) requires two 60-hit bursts in Duel and Bots on both sides of the pair. The extra fighter cases require four completed bursts on each server with all fragments accounted for. The filter cannot force identical injuries or identical numbers of cross-target hits. A missing layout has no qualifying pair.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 4 | 120.0 | 60.1 | 39.1 | 3/4 | 62.7 | 44/48 | 28.5 | 75.8 |
| Duel | v3 | 4 | 120.0 | 66.1 | 56.6 | 2/4 | 99.5 | 39/48 | 62.2 | 143.7 |
| Bots | base | 3 | 120.0 | 53.8 | 37.5 | 2/3 | 54.4 | 32/36 | 19.4 | 113.9 |
| Bots | v3 | 3 | 120.0 | 56.5 | 43.5 | 2/3 | 64.3 | 32/36 | 30.2 | 66.3 |
| Nearby | base | 2 | 274.0 | 49.8 | 206.7 | 0/2 | 179.3 | 18/24 | 145.6 | 234.0 |
| Nearby | v3 | 2 | 274.0 | 68.8 | 202.3 | 0/2 | 192.9 | 18/24 | 159.3 | 211.7 |

In Duel, the median paired increase for the second confirmation was 5.1 ms. Computing the change within each pair gives a different result from subtracting two medians. In the two matched Nearby pairs one improved and one regressed. Both builds confirmed 18 of 24 rounds in time. Checkpoint had no pair with four bursts on both sides.

### Why a shot can disappear

One [recorded volley](performance-chain-cost-rounds.csv) in Bots, V3 pair 4, had four consecutive fire rejections at positions 5–8. The player flinched. The ensuing trajectory claims referred to rounds that had never left the gun. A faster queue cannot turn those attempts into hits.

The client already cleared the predicted flight for the rejected round but silently consumed the reason. [The feedback change](https://github.com/urcades/clash/commit/cbb679b) now shows **Flinched before firing** on the existing HUD message line for two seconds if the line is free. It handles late refusals even when prediction has finished. Other players' refusals and normal cooldown races remain quiet. Repeated refusals do not keep extending the notice. This is an explanation of a server decision, with no change to hit registration or the physiology rules.

All 145 focused client tests passed with Node 24, including decoding the rejection, protecting unrelated tracers and drawing a message with no interaction prompt. Two [outdated test expectations](https://github.com/urcades/clash/commit/9a1cfc8) also failed on the unchanged build and now check separate key and action labels and the existing neutral pitch. This pass did not play-test the display in a browser.

```bash
node --check game/client/main.js
node --test game/client/test/{ammo,gun,gunner,hud,rack,pain,net}.test.mjs
```

## Where the time goes

The [round traces](performance-chain-cost-rounds.csv) retain trigger order. These are pooled [medians](../tools/perf/round_budget.py) across both builds in milliseconds. Dispatch measures the wait from receiving the contact message to starting its handler. The handler ends when the server queues the reply. The last two columns count late replies that exceed the entire deadline in the indicated intervals alone. Those intervals exclude some delivery time. We compare durations, keeping the server and client clock origins separate.

| Round | Attempts | Replies | On time | Confirmation | Dispatch | Handler | Late with wait >50 | Late with submission + handler >50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 35 | 35 | 5 | 62.6 | 0.17 | 24.2 | 0 | 29 |
| 2 | 35 | 35 | 12 | 75.84 | 37.46 | 2.19 | 17 | 0 |
| 3 | 35 | 35 | 19 | 39.72 | 0.29 | 3.23 | 14 | 0 |
| 4 | 35 | 35 | 26 | 38.94 | 0.12 | 2.92 | 7 | 0 |
| 5-12 | 280 | 276 | 267 | 38.59 | 0.11 | 3.37 | 4 | 2 |

Across 420 attempted triggers there were **329 on-time confirmations, 87 late confirmations and four rejected triggers**. Of the late confirmations, 78 came in positions 1–4. Median time from trigger to trajectory submission was 34.44 ms across all replies. An opening hit had about 16 ms left for everything else, and 29 of the 30 late opening shots already exceeded 50 ms with submission and handler time alone.

In the **456.01 ms** second confirmation on Checkpoint, portable pair 1, the client submitted at 33.73 ms. The contact waited 417.04 ms for dispatch and took 4.67 ms in the handler. The prior shot had already queued its primary reply, then occupied the session for another 466.67 ms, including 368.63 ms of CPU and 93.78 ms runnable but waiting for CPU. Letting that thread run immediately would still leave too much serial work.

### How much work can fit before the second deadline?

The second trigger's gap plus 50 ms minus the first shot's time to contact gives a budget from submission of the first shot to confirmation of the second. The CPU estimate includes the first primary handler, its follow-up work and the second primary handler on the session thread. Dispatch wait can overlap the first follow-up. Charging both would double count the stall.

[The tool](../tools/perf/volley-summary.py) computes excess time and the required percentage cut per complete match before taking medians. It assumes instantaneous delivery and zero scheduling delays. Negative excess is time left over. Over counts samples where serial CPU alone exceeds the budget.

| Layout | Build | Samples | Budget ms | CPU ms | Over | Excess ms | Cut % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 4 | 104.1 | 80.3 | 0 | -24.0 | 0.0 |
| Duel | v3 | 4 | 103.6 | 90.7 | 1 | -13.0 | 0.0 |
| Bots | base | 5 | 104.7 | 74.4 | 0 | -30.4 | 0.0 |
| Bots | v3 | 5 | 105.0 | 75.1 | 0 | -29.7 | 0.0 |
| Nearby | base | 4 | 104.6 | 225.9 | 4 | 121.7 | 53.8 |
| Nearby | v3 | 4 | 104.5 | 198.9 | 4 | 97.6 | 49.1 |
| Checkpoint | base | 4 | 103.4 | 293.1 | 4 | 188.8 | 64.4 |
| Checkpoint | v3 | 4 | 104.4 | 342.6 | 4 | 235.2 | 69.0 |

### What if CPU time fell by half?

The new [serial budget model](../tools/perf/serial_budget.py) applies the same reasoning to all 12 shots. It keeps each client's timing through submission and assumes instant delivery to a dedicated session CPU. Each hit begins once its trajectory is available and the previous hit’s follow-up is finished. The reply takes the measured primary CPU time. The follow-up then occupies that CPU before the next hit can start. The model ignores every other command, network transfer, lock and scheduling wait. It counts timings with complete counters, keeps the original shot order and lets idle time break a backlog.

The columns count confirmations within 50 ms. CPU only uses the original CPU times. The next two columns halve just one phase. The last two reduce both phases to half and a quarter of recorded cost. These are sensitivity estimates for the same work. They cannot predict how new timing would change the fight, and scheduler samples can undercount short handlers.

| Layout | Build | Rounds | Observed | CPU only | Half primary | Half follow-up | Half both | Quarter both |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| duel | before | 48 | 44 | 45 | 47 | 45 | 47 | 48 |
| duel | after | 48 | 39 | 41 | 46 | 41 | 47 | 47 |
| bots | after | 60 | 55 | 58 | 60 | 58 | 60 | 60 |
| bots | before | 60 | 53 | 57 | 59 | 57 | 59 | 59 |
| nearby | before | 48 | 36 | 38 | 40 | 42 | 44 | 48 |
| nearby | after | 48 | 37 | 37 | 41 | 41 | 46 | 48 |
| checkpoint | before | 48 | 30 | 32 | 35 | 39 | 41 | 48 |
| checkpoint | after | 48 | 28 | 32 | 33 | 39 | 41 | 48 |

The model covers 408 triggers in 34 complete matches. It excludes the incomplete V3 volley because assigning zero cost to unconfirmed shots would make their successors look artificially fast. The other failed launch had no triggers.

- With a nearby fighter, **131 of 192** confirmations actually met the target. Removing unrelated work and waits in the model raised that to **139**. Halving only primary CPU time raised it to **149**. Halving only follow-up CPU time reached **161**. Even halving both still left **20 late**. A fourfold speedup of both phases covered all 192 in this small sample.
- For the portable build alone, the median required reduction to the serial CPU path for the second shot was **53.8%** with a fresh bystander save and **64.4%** with a checkpoint. Improving the second handler in isolation cannot supply that time.
- Two shots elsewhere still missed with both phases reduced to a quarter. The first V3 Duel opener combined 37.80 ms before submission with 62.65 ms of original primary CPU. Round 12 of portable bot pair 6 took 109.20 ms just to submit. The latter points to a separate timing problem on the scripted client. It does not establish a browser stall.

## Three ways to save CPU while keeping every strike

All comparisons start at [9cbf86e](https://github.com/urcades/clash/commit/9cbf86e). Each candidate changes one thing. None reduces the number of fragments, skips pressure damage, changes flight time, replaces anatomy with a health score or lets later commands pass an earlier explosion.

- **[Preview](https://github.com/urcades/clash/commit/333bd46)** reuses tissue geometry across three operations. Selecting grenade rays and shaping a blast each used to scan the target even if the strike code already held the cells. The preview briefly takes the Fold3 writer to pair a snapshot with its changes. A new snapshot can be visible before its changes reach the listener. The empty transaction drops before the body scan and publishes nothing. Ray selection keeps the original pose, pressure uses a resting pose and the actual strike refreshes committed changes before using its own clamped pose. This adds a writer acquisition. Even a cold preview that misses creates a subscription whose sender can linger until the next voxel publication.
- **[Reads](https://github.com/urcades/clash/tree/perf/clash-projectile-reads)** reuses validated projectile mass, speed and tuning in the same strike. A round with no tissue effects has no cavity to calculate. A verified fragment with no damage model cannot mark its own surface, so it skips preparing its own wear. Armour damage, shattering, bruising, opposing weapons and knockback still run.
- **V3** recompiles the baseline and dependencies with Rust's x86-64-v3 target. This changes the instructions available to the optimizer. The binary requires a compatible host. The trial leaves the portable build and deployment flags alone.

The [replay driver](../tools/perf/fold-feeds.py) checks outcomes and warms each build once per case. Four orders balance which build runs first and which follows which. Times below are wall milliseconds from entering the strike through all its secondary effects. They exclude setup, flight, transport and verification. Each change is the median of **paired** ratios minus one. Wins count faster pairs. Each cell shows the median time for that build, so dividing table entries need not reproduce the paired percentages. Raw data also include CPU time and runnable wait from Linux scheduler counters, which can lag by a scheduler tick.

### Fights with different grenade directions

The [varied replays](performance-chain-cost-varied.csv) put an armoured fighter beside the target. For each of 16 strike times, run four trials each with standing poses and four with alternating articulated and standing poses. Compare per-seed medians within each pose group. The four-burst rows are subsets. All other rows include patterns where fewer grenades go off.

| Pose | Bursts | Base | Preview | Change | Wins | Reads | Change | Wins | V3 | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | all | 167.32 | 175.65 | +3.7% | 5/16 | 161.38 | -7.2% | 12/16 | 156.64 | -7.5% | 10/16 |
| nearby | 4 | 177.25 | 178.34 | +2.0% | 3/10 | 170.61 | -7.2% | 8/10 | 165.78 | -6.0% | 6/10 |
| moving | all | 163.76 | 169.72 | +2.0% | 6/16 | 167.54 | +4.5% | 6/16 | 163.23 | -3.9% | 10/16 |
| moving | 4 | 169.61 | 171.97 | +2.0% | 6/14 | 169.81 | +2.6% | 6/14 | 163.98 | -2.7% | 8/14 |
| combined | all | 165.48 | 173.54 | +3.0% | 11/32 | 166.64 | -1.3% | 18/32 | 159.06 | -5.0% | 20/32 |
| combined | 4 | 174.40 | 176.20 | +2.0% | 9/24 | 170.12 | -1.3% | 14/24 | 164.48 | -4.3% | 14/24 |

V3 was the only candidate with a favorable median in both pose groups. Its paired CPU cost fell 5.2% across all 32 cases and 4.3% across the 24 with four bursts. Reads performed well with a stationary bystander but slowed the articulated cases. Preview added work across the combined set.

### Fixed fights on disk

The [disk cases](performance-chain-cost-disk.csv) use an independent fresh save for each replay. The seed is in the write-ahead log (wal) or has been checkpointed once with stock settings (default). Chain has one target on Ring and 123 strikes. Nearby has a second fighter 2.13 m away on Yard and 285 strikes. Crossfire puts the two fighters half a metre apart on Yard and produces 489 strikes. The same seed and ordered combat log are required across builds and storage modes.

| Case | Save | Base | Preview | Change | Wins | Reads | Change | Wins | V3 | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 92.42 | 97.79 | +3.6% | 2/8 | 86.36 | -1.0% | 5/8 | 81.31 | -4.9% | 6/8 |
| chain | default | 118.90 | 113.45 | -6.0% | 7/8 | 115.72 | -6.5% | 5/8 | 112.08 | -7.7% | 6/8 |
| nearby | wal | 193.95 | 169.61 | -13.2% | 6/8 | 178.40 | -2.8% | 5/8 | 173.76 | -6.1% | 5/8 |
| nearby | default | 221.35 | 225.21 | +5.8% | 3/8 | 212.35 | -3.7% | 5/8 | 221.92 | -1.5% | 6/8 |
| crossfire | wal | 336.09 | 325.13 | +1.1% | 4/8 | 407.42 | +17.5% | 2/8 | 340.11 | -0.6% | 4/8 |
| crossfire | default | 422.39 | 424.21 | -2.7% | 6/8 | 401.39 | -1.0% | 5/8 | 398.07 | -2.4% | 6/8 |

Preview's 13.2% improvement on a fresh Nearby save turned into a 5.8% slowdown after a checkpoint. Reads was 17.5% slower in fresh Crossfire. V3 won 33 of the 48 disk pairings and had a favorable median in all six cells. Near-zero differences are hard to separate from host variation. For example, V3 won only four of eight fresh Crossfire comparisons.

### Opening rifle hit on undamaged armour

The [primary control](performance-chain-cost-primary.csv) has no detonations. It tests fresh armour in memory on three poses. The different ways of hitting the target matter. The paired medians give little evidence for speeding up this hit with any of the three changes.

| Pose | Base | Preview | Change | Wins | Reads | Change | Wins | V3 | Change | Wins |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 5.66 | 5.71 | +1.4% | 4/12 | 5.90 | +1.4% | 5/12 | 5.54 | +0.7% | 6/12 |
| stepping | 6.54 | 6.43 | -2.3% | 7/12 | 6.68 | +1.6% | 4/12 | 6.42 | -2.8% | 6/12 |
| turning | 9.96 | 10.11 | +4.7% | 5/12 | 9.95 | +4.0% | 5/12 | 10.15 | +3.5% | 3/12 |

### Combat checks

The three candidates each reproduced the baseline blow log, ordered strike and explosion fingerprints and final state fingerprints for 64 seeded fights. There were 1,907 strikes in Chain, 3,881 in Nearby, 6,848 in Crossfire and 4,316 in the moving case. The replay checks include tissue, severed pieces, wounds, blood, vital signs, deaths, equipment, terrain changes on Yard and other tracked state. This checks 16,952 strikes per build on this toolchain and machine. It cannot establish equivalence for all fights.

Focused Rust runs passed 99 tests on Preview and 100 on Reads, with 11 ignored in each run. The preview regression test inserts a write after taking a snapshot and verifies that the next strike sees the change, including deletion and reinsertion. The projectile tests check mass, tuning, trajectory speed and the conditions for skipping wear on the fragment itself. The Python performance suite passed 33 tests, including a check that the passive listener list matches the server source.

## Does queuing the arena feeds explain the stall?

The new [probe](../game/examples/perf-chain.rs) times the rifle strike through the first Fold3 commit hook, then the rest of the call through the last secondary effect. Both modes install that hook on a fresh database with a single writer. The first interval includes validation, collision, writes, maintenance of derived data and publication up to the hook. It ends before the live response callback would run. The second includes returning from the commit and processing the detonations. The intervals partition one clock.

**Bare** keeps the normal replay, including the Yard history listener and the game's internal subscriptions. **Hub** adds [36 passive receivers](../game/examples/perf/observers.rs) on 26 tables, matching the multiplicities in [Hub and Characters](../game/src/feeds.rs). It drains them after the timer stops. This isolates the added cost of preparing, sending and retaining changes on the writer side. In a match active readers also wake up, query the store, encode state and compete for CPU. The probe excludes those costs.

The [timing tool](../tools/perf/publication.py) checks the combat log, final state, order, epoch count and per-receiver totals. The [timings](performance-chain-cost-publication.csv) cover 12 alternating pairs in each cell after a warm-up. Values are medians in milliseconds. Differences are paired Hub minus Bare. Slower counts the pairs in which Hub took longer.

| Case | Save | Opening bare | Opening Hub | Difference | Slower | Later bare | Later Hub | Difference | Slower | Total bare | Total Hub | Difference | Slower |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | wal | 2.67 | 2.54 | -0.10 | 6/12 | 100.95 | 100.28 | -4.08 | 5/12 | 103.36 | 102.92 | -4.52 | 5/12 |
| chain | default | 4.71 | 4.76 | +0.12 | 7/12 | 130.64 | 135.32 | +6.76 | 10/12 | 136.12 | 141.06 | +6.65 | 10/12 |
| nearby | wal | 9.70 | 9.69 | -0.28 | 6/12 | 180.01 | 182.02 | +5.32 | 7/12 | 190.52 | 191.38 | +5.12 | 7/12 |
| nearby | default | 13.17 | 13.31 | +0.47 | 7/12 | 206.29 | 211.54 | +0.28 | 6/12 | 218.52 | 226.93 | +2.37 | 7/12 |
| crossfire | wal | 2.24 | 2.31 | 0.00 | 6/12 | 350.61 | 348.72 | +4.13 | 6/12 | 353.37 | 350.93 | +4.06 | 6/12 |
| crossfire | default | 4.09 | 4.65 | +0.31 | 7/12 | 431.99 | 444.54 | +25.40 | 7/12 | 436.85 | 450.08 | +26.24 | 7/12 |

The opening difference was always under half a millisecond in magnitude at the median. In Nearby, adding passive receivers changed total time by a paired median of +5.12 ms on fresh saves and +2.37 ms after a checkpoint. Even without them, the later work alone took 180.01 and 206.29 ms. In checkpointed Crossfire the total difference was +26.24 ms, with just 7 of 12 pairs slower. This is a reason to measure a real worker under load before assigning a precise cost to its input.

The [delivery counts](performance-chain-cost-counts.csv) stayed identical across repetitions and both storage modes. A delivery is a table update sent to one receiver for one commit. Changes count projected key changes summed across those deliveries. The per-table column counts each table once per epoch even if several receivers watch it. Opening counts changes for all receivers in the first commit only. Extra bytes are the difference in Fold3's pending subscription byte estimates before draining. They measure retained deltas, excluding other allocations and network packets.

| Case | Commits | Tables watched | Deliveries | Changes | Per-table total | Opening | Extra bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 127 | 26 | 886 | 18087 | 16697 | 7 | 724270 |
| nearby | 297 | 26 | 2132 | 38316 | 35078 | 6900 | 1606576 |
| crossfire | 501 | 26 | 3842 | 52258 | 46699 | 7 | 2105809 |

**The opening hits do very different things.** Nearby changes 6,679 voxel keys out of 6,900 changes delivered in that first commit. Chain and Crossfire open with a hit on a grenade and no tissue changes. The bystander replay includes a severe hip injury. Each cell moved from a fighter to a detached piece can create a deletion and an insertion. Changed keys are a poor proxy for wound count.

Across the entire Nearby fight the voxel receiver gets 29,213 changes in 70 deliveries. The item voxel receiver gets 4,022 in 250 deliveries. Five item receivers each see 574 changes over 295 deliveries. Fold3 shares raw changes to a table across its receivers. The [body](../game/src/pose.rs), [armour](../game/src/strike/fragment_armour.rs) and [debris](../game/src/strike/fragment_debris.rs) caches already subscribe during parts of the fight. Some of the work is already present in Bare. Multiplying the number of changed keys by the number of receivers overstates the copying involved.

## What to change next

1. **Replay actual opening impacts.** Use the same initial poses, rifle path, equipment, grenade seeds and material state in two local trials. Preserve time-based flight and cooldown checks. A pass that disables the feed workers can separate their wake-ups and snapshot reads from passive publication. Compare output bytes and injury order when the workers catch up. The passive experiment by itself cannot establish how expensive active readers are.
2. **Measure the cost of moving tissue between bodies.** A fragment that detaches a piece changes the owner of many cells at once. Profile [the sorted edits](../game/src/strike.rs), Fold3 point reads, graph maintenance and publication separately for the large first hit. Compare changed keys to the number of distinct body, part and material groups. If reduction is expensive, combine updates to identical count keys within one transaction before propagating them through [the view graph](../game/src/schema.rs). Check intact muscle, tissue mass, organ thresholds, severed pieces, bleeding, death events and the ordering of subscriber updates at every commit.
3. **Measure how much work a fragment can safely reuse.** Trace which armour and tissue regions change between successive hits. Reuse preparation only when the touched regions, pose and equipment are still current. Count how often those assumptions fail in a four-grenade fight. Give up the optimization if checking for changes costs as much as rebuilding. Moving all explosions onto another thread without enforcing dependencies risks approving a shot after the player lost the ability to fire.

For a deployment decision, repeat the comparison with the actual container compiler settings and host CPUs, a browser clock, moving players and realistic network latency. Verify both Deathmatch and Shellshock under sustained load. The integration branch retains the same server behavior.

## Reproduce

Use the [benchmark branch](https://github.com/urcades/clash/tree/perf/clash-chain-cost) and fetch the linked experimental branches first. The measurements used Linux on an AMD EPYC 9V74, Rust 1.93.1, Python 3.12 and Node 24.24.0. Use the game assets, cached locked dependencies, a free local port and a CPU that supports x86-64-v3. Adjust the four CPU IDs if necessary. The standard Cargo release profile differs from the container build with fat LTO and one codegen unit.

The portable server and primary control reused release artifacts from `5c3b195`. The only source differences through `9cbf86e` are the replay and seed examples. The fresh fixture used the earlier seed binary. Its only difference is the absence of the opt-in checkpoint. The checkpoint harness rejected that binary before launching the first server, so the checkpoint trials used a rebuilt seed example with the original game library. The publication example also linked that library with `rustc -O`. The commands below build the equivalent sources through Cargo. The HUD change on this branch followed the server builds and does not run in the scripted clients.

```bash
set -euo pipefail
work=$(mktemp -d)
for spec in base=9cbf86e preview=333bd46 reads=66fef91 v3=9cbf86e; do
  label=${spec%=*}
  d="$work/$label"
  mkdir "$d"
  git worktree add --detach "$d/project" "${spec#*=}"
  (
    cd "$d/project"
    unset RUSTFLAGS
    if test "$label" = v3; then export RUSTFLAGS="-C target-cpu=x86-64-v3"; fi
    CARGO_TARGET_DIR="$d/build" cargo build --release --offline --locked -p duel \
      --lib --bin duel --example perf-chain --example perf-primary --example perf-seed
  )
  cp "$d/build/release/duel" "$d/build/release"/examples/perf-{chain,primary,seed} "$d/"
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
CARGO_TARGET_DIR="$work/probe" cargo build --release --offline --locked -p duel --example perf-chain
python3 -B -m unittest discover -s tools/perf -p 'test_*.py'
args=("$work"/{base,preview,reads} --builds base preview reads --fourth v3 "$work/v3")
driver=tools/perf/fold-feeds.py
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 4 > "$work/varied.csv" &
seeds=$!
taskset -c 2 python3 -B tools/perf/publication.py "$work/probe/release/examples/perf-chain" \
  --pairs 12 --counts "$work/counts.csv" > "$work/publication.csv" &
probe=$!
taskset -c 0 python3 -B "$driver" primary "${args[@]}" --repeats 12 > "$work/primary.csv"
taskset -c 0 python3 -B "$driver" store "${args[@]}" --repeats 8 > "$work/disk.csv"
wait "$seeds"
wait "$probe"
```

Run the local clients after the replay jobs finish. The commands group the six bot pairs together for convenience. The actual run interleaved the first four pairs with Duel and ran the last two after Checkpoint. The log files give the match directories for [round_trace.py](../tools/perf/round_trace.py). Each trace joins client and server events by round ID. Inspect the log for any warning from `--skip-empty`. Verify on the server whether any trigger was attempted before excluding an empty client file.

```bash
export CLASH_TRACE_ROUNDS=1 WARMUP_MS=1800 PORT=19954 SERVER_CPU=0,1 CLIENT_CPU=3
pair=(taskset -c 3 python3 -B tools/perf/volley.py "$work/base/duel" \
  "$work/v3/duel" "$work/base/perf-seed" --cadence-ms 90)
"${pair[@]}" --pairs 4 --close --case 2,0,1040 > "$work/duels.csv" 2> "$work/duels.log"
"${pair[@]}" --pairs 6 --close --case 2,3,1040 > "$work/bots.csv" 2> "$work/bots.log"
"${pair[@]}" --pairs 4 --nearby > "$work/nearby.csv" 2> "$work/nearby.log"
CLASH_SEED_CHECKPOINT=1 "${pair[@]}" --pairs 4 --nearby > "$work/table.csv" 2> "$work/table.log"
for case in duels bots nearby table; do
  python3 -B tools/perf/volley-summary.py "$work/$case.csv" --budget
  python3 -B tools/perf/volley-summary.py "$work/$case.csv" --budget --paired
done
python3 -B tools/perf/round_trace.py --skip-empty \
  --volley-log "$work/duels.log" 2,0,1040 duel \
  --volley-log "$work/bots.log" 2,3,1040 bots \
  --volley-log "$work/nearby.log" 3,0,1040 nearby \
  --volley-log "$work/table.log" 3,0,1040 checkpoint > "$work/rounds.csv"
python3 -B tools/perf/round_budget.py "$work/rounds.csv"
python3 -B tools/perf/serial_budget.py "$work/rounds.csv"
```
