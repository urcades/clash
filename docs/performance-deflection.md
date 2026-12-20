# Why another rifle hit can still take 190 ms

**Keep the gameplay changes experimental.** [This branch](https://github.com/urcades/clash/tree/perf/clash-deflection) reached the 50 ms trigger-to-confirmation target for **eight of eight** second shots in matched two-grenade fights, up from five. The median fell from 41.4 to 37.3 ms. With an armoured bystander, however, second shots took **173.1 → 190.3 ms** across ten pairs. Neither build met the deadline in any of those pairs. The candidate's slowest second confirmation took 316.6 ms.

The reference is [d6b6172](https://github.com/urcades/clash/commit/d6b6172) and the candidate gameplay code is [6d208e2](https://github.com/urcades/clash/commit/6d208e2). These are local Shellshock tests. Of 44 attempts, 42 completed. Across those complete volleys the reference delivered 200/252 confirmations within 50 ms of the trigger and the candidate delivered 203/252. This distribution of fights was chosen for stress testing. It doesn't estimate the mix on a production server.

The [integration branch](https://github.com/urcades/clash/tree/perf/clash-frame-time) gets the replay and CPU budget tools. The collision and armour work stays here. Nothing was deployed.

## What can safely run faster

A trigger acknowledgement means the server accepted a round. It doesn't tell the player what the round did. The [session](../game/src/session.rs) already sends the first impact response after its Fold3 commit, before the grenades finish. For shot two the [weapon rules](../game/src/gun.rs) must still check the shooter's hands, ammunition and ability to fire. An intervening blast can also change the target, strip armour and destroy cover. Moving the explosion to a worker would still require waiting for its effects before deciding the next hit. This pass reduces work inside that interval.

- **Reuse the collision grid when its addresses are unchanged.** [Tissue](../game/src/pose.rs) and [worn gear](../game/src/strike/fragment_armour.rs) each keep an identity for the lifetime of an ordered, subscribed projection. Ordinary updates can change a cell's contents or remove it. If the identity and length match, the locations and indices must be the same. A new cell, changed geometry, missed update or replacement projection requires a fresh scan. The previous identity stays alive until comparison so allocation reuse can't produce a false match. Shrinking projections still compact or rebuild. Debug builds compare every address.
- **Limit impact-angle work to the cells that matter.** The [strike solver](../game/src/strike.rs) queries the five-by-five-by-five neighbourhood directly in both grids. A 125-bit mask counts overlaps only once. Looking up the bone for each height also covers hits across an articulated knee. The original scan remains available for other paths.
- **Discard distant bones before checking for bruises.** The solver tests each bone's transformed bounds against the maximum bruise distance. Nearby cells still use the original integer truncation, tissue state, exclusion of already hit cells and distance ties broken by voxel key. Adjacent limbs can still take damage. Only a single posed body can supply cached tissue to this search.
- **Combine repeated writes to a plate cell within one strike.** Overlapping shatter discs can mark and then remove the same cell. Keep the original contacts for logs and glances. Apply edits in their original order per cell, account for torn material once and skip redundant writes. This relies on the current rule that a cell receives at most one push in a strike. It doesn't combine transactions across fragments.

These changes leave the wound, blood loss, death and bot rules intact. The previous [impact experiment](https://github.com/urcades/clash/blob/perf/clash-impact/docs/performance-impact.md) remains separate. It slowed the nearby-player trial, so the reference here is the [earlier integration build](performance-aftershock.md).

## How to read the live results

The [raw matches](performance-deflection-final.csv) use two local release servers in alternating order, one at a time, each pinned to logical CPUs 0 and 1. The WebSocket clients run on CPU 3. The Yard setup uses the same seat seed, 1.8 s warm-up, 28.3 m rifle shot and 90 ms cadence as the [earlier tests](performance-surge.md#what-the-measurements-mean). The third-player trial puts another armoured rifleman 2.13 m from the target. No bots run in that trial. Each complete volley fires 12 rounds.

All times below are milliseconds. “From trigger” includes roughly 34 ms of simulated flight plus client scheduling. “Contact” starts at trajectory submission and ends at the server's authoritative impact response. “Follow-up” is the server's work after returning the first hit. Dispatch is waiting to enter a handler. Values for individual shots are medians. The p95 pools rounds within each scenario using nearest rank. Those rounds are correlated. Neither rendering nor a wide-area network is measured.

The matched two-player rows require two completed 60-hit bursts on both releases. The bystander row requires four completed bursts on both releases with all fragment hits accounted for. The actual hits, wounds and timing still vary between live fights.

### Matched workloads

| Trial | Pairs | Fragment hits | First contact | First from trigger | Second contact | Second from trigger | Second ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 5 | 275.0 → 279.0 | 19.1 → 22.8 | 53.5 → 57.9 | 138.1 → 161.7 | 172.1 → 196.1 | 0/5 → 0/5 | 172.0 → 196.1 | 43/60 → 43/60 |
| Two players | 6 | 120.0 → 120.0 | 23.5 → 18.7 | 57.6 → 53.0 | 2.4 → 2.7 | 37.2 → 37.3 | 4/6 → 6/6 | 67.0 → 67.2 | 60/72 → 65/72 |
| Two players + 3 bots | 2 | 120.0 → 120.0 | 39.6 → 15.0 | 74.0 → 49.2 | 31.0 → 3.8 | 65.5 → 38.2 | 1/2 → 2/2 | 85.7 → 74.4 | 21/24 → 19/24 |

| Trial | Pairs | Follow-up | Follow-up CPU | Runnable wait | Second fire dispatch | Second contact dispatch | Second handler |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 5 | 208.8 → 227.7 | 181.3 → 205.0 | 26.7 → 31.6 | 170.0 → 194.5 | 136.4 → 160.3 | 1.5 → 1.3 |
| Two players | 6 | 64.9 → 56.5 | 55.5 → 50.3 | 11.0 → 5.8 | 27.6 → 21.9 | 0.1 → 0.1 | 1.9 → 2.1 |
| Two players + 3 bots | 2 | 85.9 → 67.6 | 59.0 → 52.5 | 26.6 → 14.9 | 63.2 → 28.6 | 28.9 → 1.2 | 1.9 → 2.4 |

### What happened in the eight matched two-grenade pairs

Six pairs had no bots and two had three bots. The median second confirmation improved from 41.4 to 37.3 ms. Four of eight were faster individually. More importantly for a deadline, **5/8 → 8/8** arrived within 50 ms of the trigger. First-shot follow-up CPU fell from 56.9 to 50.8 ms, and second-shot dispatch fell from 4.2 to 0.1 ms. With no bots, the second median barely moved. The two bot pairs are too few to establish a repeatable benefit under contention.

The total within 50 ms went from **81 to 84 of 96 rounds**. Measuring only contact gives 93 → 95, which overstates how often the player saw a timely reply from the trigger. The p95 from trigger **worsened from 68.0 to 74.1 ms**. All eight late shots in rounds 3–12 on the candidate would still miss after subtracting dispatch delay. The handler itself or the time before contact matters there.

| Rounds | Shots per build | Late | Late after subtracting dispatch | Flight and scheduling | Dispatch | Handler | Handler CPU | Runnable wait | From trigger p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 8 | 7 → 4 | 7 → 4 | 34.3 → 34.3 | 0.1 → 0.1 | 23.1 → 17.6 | 19.9 → 14.4 | 2.4 → 1.4 | 88.7 → 67.2 |
| Second | 8 | 3 → 0 | 0 → 0 | 34.6 → 34.3 | 4.2 → 0.1 | 1.9 → 2.1 | 1.9 → 2.0 | 0.1 → 0.1 | 85.7 → 49.6 |
| 3–12 | 80 | 5 → 8 | 4 → 8 | 34.3 → 34.4 | 0.1 → 0.1 | 3.4 → 3.1 | 3.1 → 3.0 | 0.3 → 0.2 | 50.7 → 74.1 |

### Every completed volley

| Trial | Completed | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger | Slowest confirmation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 10/10 → 10/10 | 170.5 → 184.2 | 138.0 → 151.0 | 103/120 → 102/120 | 172.0 → 187.6 | 88/120 → 89/120 | 256.0 → 316.6 |
| Two players | 6/6 → 6/6 | 30.6 → 17.6 | 31.8 → 31.8 | 71/72 → 71/72 | 67.0 → 67.2 | 60/72 → 65/72 | 92.7 → 89.8 |
| Two players + 3 bots | 5/6 → 5/6 | 44.0 → 36.6 | 34.6 → 41.8 | 57/60 → 58/60 | 68.8 → 75.9 | 52/60 → 49/60 | 156.2 → 231.1 |

Each release had one failed setup with bots. The expected rifle wasn't available at warm-up in reference pair 2 and candidate pair 5. Both attempts remain in the data.

Counting all complete two-player matches with and without bots, the second round met 50 ms in 7/11 → 9/11 volleys. The slowest second round with bots took **156.2 → 231.1 ms**. These are different fights. Reference pair 6 recorded 225 fragment hits, and candidate pair 3 recorded 293. In the latter, the opening follow-up used 248.7 ms of CPU and waited 20.5 ms to run. Shot two spent 194.2 ms waiting to start and only 1.7 ms in its own handler. A faster handler for the second hit could do little for that particular stall.

### The nearby third player

The candidate was faster in six of ten individual pairs, but the median and tail both got worse. The reference triggered four explosions in every match. The candidate triggered four in five matches, three in four matches and two in one match. The seed program fixes equipment and poses. Fragment directions also depend on strike time. Fewer bursts in a handful of live fights are insufficient evidence of any change in the rules.

In the five pairs with four bursts on both builds, the candidate was faster twice. The median rose from 172.1 to 196.1 ms. The median second handler took only 1.3 ms, with 160.3 ms spent waiting to enter it. The sample is small and fragment counts differ. This comparison doesn't establish how much of the slowdown came from the patch. It does rule out claiming consistent relief under this load.

The worst candidate run was pair 9, with 282 fragment hits. The first impact took 85.2 ms from trigger. Then its follow-up occupied 318.9 ms, including 227.9 ms of CPU and 90.3 ms of runnable wait. The second contact waited 276.7 ms before a 2.7 ms handler. Trigger-to-confirmation times for rounds two through five were 316.6, 230.8, 138.3 and 49.995 ms. No completed match recorded CPU quota throttling. The original roughly 491 ms stall came from a different fight, so these numbers cannot measure a speedup against it.

### How far the second shot is from 50 ms

The [summary tool](../tools/perf/volley-summary.py) now accepts `--budget`. To estimate how much time is available from submitting trajectory one to the deadline for shot two, start with the measured gap between triggers, add 50 ms and subtract the time from the first trigger to the first trajectory submission. Compare this with the CPU time spent on the first primary impact, its follow-up and the second primary impact. This assumes free transport, no wait to run and no cost to accept the second trigger. It gives an optimistic lower bound on the fraction of that serial work that has to leave the critical path. Linux CPU counters can lag a scheduler tick.

All columns are medians over individual volleys except the count over budget. A negative difference means there is time left for other work. The required cut is zero in such a volley.

| Group | Build | Budget ms | Serial CPU ms | Difference ms | Over budget | Minimum reduction |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Matched two bursts | before | 104.9 | 79.5 | -25.7 | 0/8 | 0.0% |
| Matched two bursts | after | 104.8 | 68.5 | -36.1 | 0/8 | 0.0% |
| Matched four bursts | before | 104.9 | 197.0 | 93.1 | 5/5 | 47.2% |
| Matched four bursts | after | 104.0 | 227.0 | 113.6 | 5/5 | 50.9% |
| All bystander | before | 105.0 | 200.4 | 95.3 | 10/10 | 47.5% |
| All bystander | after | 104.5 | 198.6 | 94.3 | 10/10 | 46.5% |

## Identical fights

In the [first comparison](performance-deflection-replays.csv), each program ran a warm-up pair, then alternated which build went first. The [fixed cases](../tools/perf/fragments.mjs) ran on CPU 0 while a separate set of [varied patterns](../tools/perf/sweep.py) ran on CPU 1. No live server or compiler was running. The replay timer covers the strike and all its consequences, including pressure and secondary explosions. It excludes flight, network delivery, initial body preparation and checking the returned state.

### First comparison

“Change” compares the two medians. “Paired difference” takes the median of the differences within each pair. Lower is better in both columns. The two measures can point in different directions, as they do for the two-grenade Ring replay. “Faster” counts pairs with shorter elapsed time on the candidate. CPU counters can lag by a scheduler tick, especially for the three single-impact cases.

| Case | Elapsed ms | Change | Paired difference ms | Faster | Thread CPU ms | Lower CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.33 → 5.82 | +34.3% | +0.96 | 1/9 | 6.54 → 7.80 | 1/9 |
| stepping | 5.38 → 5.30 | -1.4% | -0.35 | 6/9 | 8.30 → 8.20 | 4/9 |
| turning | 7.78 → 7.90 | +1.6% | +0.49 | 4/9 | 9.25 → 8.77 | 3/9 |
| bare | 50.22 → 54.85 | +9.2% | +0.66 | 4/9 | 53.57 → 55.59 | 4/9 |
| power | 78.66 → 76.17 | -3.2% | -2.73 | 6/9 | 78.39 → 77.73 | 6/9 |
| chain | 90.25 → 98.09 | +8.7% | -3.99 | 11/17 | 91.67 → 96.40 | 11/17 |
| nearby | 156.34 → 148.98 | -4.7% | -7.36 | 10/15 | 155.97 → 149.07 | 9/15 |
| crossfire | 331.91 → 344.48 | +3.8% | +17.28 | 4/11 | 330.38 → 342.05 | 4/11 |

### Where fragment processing changed

The [separate instrumented pairs](performance-deflection-stages.csv) sum each stage across fragment hits, then take the median of seven runs. These totals exclude the original rifle impact and pressure strikes. Armour time is included in setup. Tail includes commit and cleanup.

| Case | Begin | Setup | Armour | Contact search and resolution | Damage | Tail |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 0.09 → 0.14 | 9.37 → 10.59 | 5.85 → 6.77 | 14.47 → 12.83 | 35.11 → 41.75 | 7.12 → 8.71 |
| nearby | 0.21 → 0.22 | 21.66 → 24.15 | 14.72 → 16.53 | 30.65 → 23.91 | 35.39 → 37.33 | 20.64 → 20.04 |
| crossfire | 0.39 → 0.41 | 35.92 → 36.43 | 23.38 → 23.69 | 52.97 → 43.75 | 136.68 → 137.52 | 37.68 → 38.75 |

Contact work fell in all seven nearby pairs and all seven crossfire pairs. The nearby median saved 6.74 ms there. More expensive setup and damage offset part of that saving. Only four nearby runs out of seven got faster end to end with instrumentation. In the Ring, setup and damage each took longer in six of seven pairs.

### Different fragment directions and poses

Each [timed sweep](performance-deflection-sweeps.csv) uses the same 16 seeds on both servers. “Moving” alternates articulated poses during fragment hits with resting poses for pressure on the same bodies. Both sides have to agree on every ordered blow and on the event and final-state fingerprints before a timing is accepted. This also checks that each run matches the warm-up. The 128 timed pairs covered 32,788 blow entries per release, counting repeated patterns.

Take the median of four runs per seed and release first. Each row then weights those seeds equally. The difference and percentage columns are medians of per-seed changes. Faster counts seeds, not repetitions. Hit counts include the rifle and pressure strikes.

| Case | Bursts | Seeds | Hits | Elapsed ms | Paired change | Faster | Thread CPU ms | Lower CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | 2 | 3 | 144–149 | 97.7 → 92.6 | -8.0 (-8.4%) | 3 | 98.7 → 94.1 | 3 |
| nearby | 3 | 3 | 213–216 | 136.3 → 119.9 | -16.5 (-12.1%) | 3 | 137.5 → 122.5 | 3 |
| nearby | 4 | 10 | 245–296 | 169.0 → 157.6 | -7.5 (-4.3%) | 7 | 169.1 → 157.6 | 7 |
| nearby | all | 16 | 144–296 | 160.9 → 148.8 | -12.0 (-8.4%) | 13 | 161.1 → 149.2 | 13 |
| moving | 3 | 2 | 211–213 | 136.5 → 137.8 | +1.4 (+1.0%) | 0 | 137.2 → 139.0 | 0 |
| moving | 4 | 14 | 230–289 | 177.0 → 179.6 | +1.8 (+1.0%) | 6 | 176.8 → 179.5 | 5 |
| moving | all | 16 | 211–289 | 173.9 → 179.0 | +1.4 (+1.0%) | 6 | 174.3 → 178.7 | 5 |
| Both | all | 32 | 144–296 | 168.3 → 165.7 | -3.3 (-2.0%) | 19 | 167.8 → 164.9 | 18 |

### Repeat with each program alone

The stationary single hit, crossfire and moving patterns looked worse on the first pass. I scheduled an additional [21 pairs of each fixed case](performance-deflection-control.csv) and [four pairs per seed](performance-deflection-isolated.csv) after seeing those results. The fixed cases ran in sequence on CPU 0, then the seed sweeps on CPU 1. All other benchmark programs were idle. These are follow-up measurements, reported separately because the sampling plan and competing load changed.

| Case | Elapsed ms | Change | Paired difference ms | Faster | Thread CPU ms | Lower CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.43 → 4.23 | -4.6% | -0.11 | 12/21 | 7.02 → 6.50 | 8/21 |
| stepping | 4.84 → 4.74 | -2.2% | -0.12 | 14/21 | 6.73 → 7.58 | 9/21 |
| turning | 7.98 → 7.83 | -2.0% | -0.08 | 12/21 | 9.51 → 9.98 | 8/21 |
| bare | 50.05 → 49.79 | -0.5% | +0.13 | 10/21 | 51.14 → 51.15 | 9/21 |
| power | 64.81 → 60.50 | -6.6% | -2.89 | 15/21 | 65.67 → 61.20 | 15/21 |
| chain | 84.77 → 80.00 | -5.6% | -4.98 | 18/21 | 86.58 → 80.90 | 18/21 |
| nearby | 161.83 → 155.71 | -3.8% | -4.04 | 16/21 | 161.64 → 153.67 | 15/21 |
| crossfire | 316.18 → 304.42 | -3.7% | -10.77 | 16/21 | 312.23 → 300.16 | 17/21 |

The isolated simulation got faster in 18/21 Ring pairs, 16/21 nearby pairs and 16/21 crossfire pairs. The largest median saving across the three was 11.76 ms in crossfire. The initial standing slowdown didn't repeat. These gains are useful for the simulation, but much smaller than the roughly 100 ms of excess CPU in the larger live fights. This test cannot attribute differences between the two passes solely to contention.

| Case | Bursts | Seeds | Hits | Elapsed ms | Paired change | Faster | Thread CPU ms | Lower CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | 2 | 3 | 144–149 | 90.0 → 92.3 | +1.7 (+1.9%) | 1 | 90.5 → 94.1 | 1 |
| nearby | 3 | 3 | 213–216 | 123.2 → 129.3 | +2.3 (+1.9%) | 0 | 124.0 → 128.9 | 0 |
| nearby | 4 | 10 | 245–296 | 154.6 → 155.0 | -3.0 (-1.8%) | 6 | 155.4 → 153.3 | 7 |
| nearby | all | 16 | 144–296 | 148.3 → 146.1 | +1.6 (+1.2%) | 7 | 148.1 → 147.2 | 8 |
| moving | 3 | 2 | 211–213 | 131.1 → 128.9 | -2.3 (-1.7%) | 2 | 131.8 → 130.6 | 2 |
| moving | 4 | 14 | 230–289 | 156.6 → 157.4 | -1.9 (-1.2%) | 9 | 156.7 → 157.0 | 9 |
| moving | all | 16 | 211–289 | 155.8 → 156.1 | -2.3 (-1.6%) | 11 | 156.0 → 155.8 | 11 |
| Both | all | 32 | 144–296 | 152.1 → 150.0 | -0.6 (-0.4%) | 18 | 153.2 → 151.5 | 19 |

Only **8 of the 32 seed and pose combinations were faster in both passes**. Three were slower in both. The direction changed for the remaining 21. This explains why one fixed fragment seed is a poor way to qualify a release. Keep both timed sweeps and full WebSocket trials when evaluating a change to the simulation.

## What is still expensive

I took a separate exploratory CPU profile during `apply_shot` on two passes of both 16-seed nearby cases, with default player weight prepared before each run. Linux `ITIMER_PROF` requested a sample every 1 ms of CPU, with up to 40 stack frames per sample. This yielded 3,602 stacks for the reference and 2,954 for the candidate. These are **inclusive shares of samples**. Categories can overlap. The sampling runs overlapped other work, so the sample counts themselves are unsuitable for measuring the speedup.

| Call found in stack | Reference | Candidate |
| --- | ---: | ---: |
| Fold3 database commit | 19.1% | 20.5% |
| Grid contact search | 14.4% | 14.3% |
| Armour projection | 8.7% | 8.3% |
| Tissue connectivity after damage | 5.7% | 7.8% |

Of the candidate's 606 stacks in a Fold3 commit, 328 included finishing storage and 271 included running the incremental dataflow graph. The latter group included 133 in a table feed. In the [pinned Fold3 graph](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/dataflow/graph.rs#L727), every run calls the table feeds before visiting the dirty operators. An ordinary table feed calls [`WriteTx::keyspace`](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/txn.rs#L940), which creates a handle on first use even when that table has no changes. Measure the number of those handles created solely for empty reads. Then test a read of an existing transaction overlay that reports an empty delta without opening a missing handle. Handle rebuilds, failed transactions, multiple graph runs in one write and staged inputs explicitly. Keep the ordered event and subscriber checks. Estimates based on this profile alone are too small to assume that fixing commits would meet the entire bystander deadline.

## Verification

The locked release build and `cargo check --locked --offline -p duel --lib --bin duel --examples` passed. **329 selected Rust tests passed**. That includes 328 in the main selection plus the timing-sensitive spawn-heat test run alone. Tests cover stale projections of equal length, shins, overlapping armour, rotation, ties, repeated hits and how many cells tear. The full workspace suite wasn't run. Six Python tests passed. The existing [kill-credit test](performance-aftershock.md#verification) still fails separately at [dm.rs](../game/src/dm.rs). It expects `None` where the reference and this release both return `Some(2)`. No scoring code was changed.

Four 16-seed sweeps matched the reference on the strike and detonation order, selected final table fingerprints and **16,952 combat log entries in order**. The log counts were 1,907 in the Ring, 6,848 in close crossfire, 3,881 with the nearby player and 4,316 with changing poses. This checks many fracture patterns but cannot prove equivalence for all possible fights. The live trials cover Shellshock. These results don't establish Deathmatch or production latency.

## How to repeat the comparison

Use two worktrees with the same browser assets and separate target directories. Set `BASE` to the [reference](https://github.com/urcades/clash/commit/d6b6172) and `FINAL` to the branch with this report. The reference server and library used here were built at 547af1e, with identical game, client and dependency sources. These runs used Linux, Rust 1.93.1 and Node 24.24.0. The example programs below link the same measuring code to both release libraries. The two sets of replays run on separate logical CPUs. Live matches start after both finish.

```bash
set -eu
for dir in "$BASE" "$FINAL"; do
  (cd "$dir" && cargo build --locked --release -p duel --lib --bin duel --example perf-seed)
done
cd "$FINAL"
work=$(mktemp -d)
base="$BASE/target/release"
final="$FINAL/target/release"
for kind in chain primary fragments; do
  for version in base final; do
    if [ "$version" = base ]; then lib="$base"; else lib="$final"; fi
    rustc --edition=2024 -O -L dependency="$lib/deps" --extern duel="$lib/libduel.rlib" \
      "game/examples/perf-$kind.rs" -o "$work/$kind-$version"
  done
done
for flags in '--sweep' '--crossfire --sweep' '--nearby --sweep' '--nearby --posed-sweep'; do
  for version in base final; do
    "$work/chain-$version" $flags | grep -E '^(seed=|blow: )' > "$work/$version.events"
  done
  diff -q "$work/base.events" "$work/final.events"
done
taskset -c 1 python3 -B tools/perf/sweep.py "$work/chain-base" "$work/chain-final" \
  --pairs 4 > "$work/sweeps.csv" &
sweep=$!
compare() {
  kind=$1
  shift
  CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 0 node tools/perf/fragments.mjs \
    "$work/$kind-base" "$work/$kind-final" "$@"
}
compare chain 17
compare chain 15 --nearby
compare chain 11 --crossfire
compare primary 9
compare fragments 9
for flags in '' --nearby --crossfire; do
  CLASH_STATS=1 compare chain 7 $flags
done
wait "$sweep"
volley() {
  WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$base/duel" "$final/duel" "$base/examples/perf-seed" \
    --cadence-ms 90 "$@"
}
volley --pairs 6 --case 2,0,1040 --case 2,3,1040 --close > "$work/two.csv"
volley --pairs 10 --nearby > "$work/third.csv"
for f in "$work/two.csv" "$work/third.csv"; do
  python3 tools/perf/volley-summary.py --paired --budget "$f"
done
for kind in primary fragments chain; do
  compare "$kind" 21
done
compare chain 21 --nearby
compare chain 21 --crossfire
taskset -c 1 python3 -B tools/perf/sweep.py "$work/chain-base" "$work/chain-final" \
  --pairs 4 > "$work/isolated.csv"
python3 -B -m unittest discover -s tools/perf
```
