# Measuring the 50 ms deadline across rifle hits and chain reactions

**All ten second shots met 50 ms in the matched two-grenade trials, up from six.** The median from trigger to authoritative confirmation fell from 47.4 to 39.7 ms. Across the full volleys the change was smaller, from 104 to 107 timely confirmations out of 120. Seven opening shots and six later rounds still missed. The faster second shots came mainly from four trials with bots. With no bots the second-shot median was effectively unchanged.

**Keep this release experimental.** A nearby third fighter made second shots slower in nine of 14 pairs. The median rose from 160.9 to 177.1 ms, and no second shot in that scenario met 50 ms on either server. The code and measurements are on [perf/clash-impact](https://github.com/urcades/clash/tree/perf/clash-impact). The [integration branch](https://github.com/urcades/clash/tree/perf/clash-frame-time) keeps the earlier changes. Nothing here was deployed.

This compares [05d90b5](https://github.com/urcades/clash/commit/05d90b5) with [3f45b88](https://github.com/urcades/clash/commit/3f45b88) in [the same local Yard setup](performance-surge.md#what-the-measurements-mean). Both sides include the [previous changes to moving target validation and pressure sweeps](performance-aftershock.md). The game server and benchmark clients exchange real WebSocket messages on Linux loopback. The 28.3 m rifle flight takes about 34 ms. That leaves about **16 ms** for all work after contact to confirm damage within 50 ms of pulling the trigger. The client fires every 90 ms.

No browser rendering or WAN transit is included. This pass tests Shellshock and the shared physical simulation. It does not measure a production server or live Deathmatch latency.

## What changed

- [Reuse the opening projection](https://github.com/urcades/clash/commit/a1697e8). When a round hits a single fighter carrying a grenade, the armour reader keeps the metadata needed to start a chain. Only if the shot lights a grenade does it retain the input buffers and subscribe to tissue and gear changes. This happens inside the same Fold3 writer. Its snapshot still describes the fighter **before** the strike. The first fragment drains the rifle damage and intervening commits before contact. A changed suit, a new voxel or a missed subscription falls back to a full read. Multiple targets and loose pieces keep their ordinary path. No strike or commit moves ahead of another.
- [Skip the interior of an attached body](https://github.com/urcades/clash/commit/de7481b). When a single connected mass of structural tissue already holds over half the cells, start the remaining walk at its unlabelled neighbours. Reachability alone decides attachment. When two masses could claim the same tissue, retain the original ordered search to break ties.
- [Trace all primary impacts](https://github.com/urcades/clash/commit/576b294). With `CLASH_STATS=1`, the server records a committed impact by round and strike ID after queuing the reply. The 25 ms slow-strike cutoff missed many shots that were already late. The [launcher](../tools/perf/volley.py) leaves absent measurements blank. An armour timing is part of setup throughout this report.
- [Separate nested detonations](https://github.com/urcades/clash/commit/c97b6dd). Each successful hand grenade reports the time to break the environment, process fragments and apply pressure. Each phase excludes its children. The parent still reports its total including children. The extra timing and output are off in normal play.

## Full server comparison

The [attempts and per-round measurements](performance-impact-final.csv) include the instrumented release with the extra timing enabled. The reference has the earlier statistics only. Both servers have CPUs 0 and 1, with client traffic on CPU 3. Results are medians in milliseconds except where marked. The p95 pools the individual rounds of the selected volleys, using nearest rank. The 50 ms count starts at the trigger unless labelled contact. An accepted trigger alone never counts as a confirmed hit.

### Matched workloads

A pair requires two complete 12-round volleys. Each two-player row requires exactly two 60-hit bursts on both releases. A bystander row requires four completed opening explosions on both sides. Damage can still differ at the same explosion count. The seed fixes player positions, while shot time participates in fragmentation and bot behaviour varies.

| Trial | Pairs | Fragment hits | First contact | First from trigger | Second contact | Second from trigger | Second ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 7 | 273.0 → 274.0 | 29.4 → 28.8 | 63.1 → 63.4 | 143.5 → 149.4 | 177.5 → 183.5 | 0/7 → 0/7 | 182.1 → 169.7 | 60/84 → 62/84 |
| Two players | 6 | 120.0 → 120.0 | 28.2 → 21.2 | 62.9 → 56.6 | 4.5 → 5.2 | 39.4 → 39.6 | 5/6 → 6/6 | 62.4 → 61.0 | 65/72 → 63/72 |
| Two players + 3 bots | 4 | 120.0 → 120.0 | 17.2 → 16.5 | 51.6 → 50.7 | 26.5 → 6.4 | 61.6 → 40.6 | 1/4 → 4/4 | 57.3 → 51.2 | 39/48 → 44/48 |

| Trial | Pairs | Follow-up | Follow-up CPU | Runnable wait | Second fire dispatch | Second contact dispatch | Second handler |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 7 | 207.7 → 220.5 | 190.8 → 187.4 | 21.1 → 24.4 | 174.6 → 181.6 | 140.4 → 147.9 | 1.3 → 1.3 |
| Two players | 6 | 61.9 → 65.6 | 53.4 → 54.4 | 9.2 → 9.2 | 35.4 → 34.0 | 2.6 → 2.6 | 1.8 → 1.8 |
| Two players + 3 bots | 4 | 94.1 → 72.2 | 64.4 → 57.9 | 32.1 → 10.4 | 53.5 → 35.7 | 23.6 → 3.6 | 3.1 → 2.6 |

Across the ten matched two-grenade pairs, **104 → 107 of 120** confirmations met 50 ms. The median opener fell from 58.7 to 51.0 ms, the second confirmation from 47.4 to 39.7 ms, and the pooled p95 from 62.1 to 56.0 ms. All 120 contacts on the new server met 50 ms measured from the end of flight, up from 119. The slowest second confirmation took 49.0 ms, down from 91.0 ms.

**The benefit was concentrated in the four matched bot pairs.** Their median second-shot dispatch wait fell from 23.6 to 3.6 ms. The thread also spent 21.7 ms less waiting to run during the first follow-up. That difference is larger than the 6.5 ms reduction in median follow-up CPU. Scheduling and bot encounters can vary between runs. With no bots, the second-shot median was nearly flat, 39.4 → 39.6 ms, and two fewer rounds met the deadline across all 72. These samples are too small to claim a general bot performance improvement.

### All complete volleys

| Trial | Completed | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger | Slowest confirmation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 14/14 → 14/14 | 160.8 → 169.6 | 128.3 → 136.6 | 147/168 → 145/168 | 162.1 → 170.7 | 123/168 → 122/168 | 278.1 → 273.2 |
| Two players | 6/6 → 6/6 | 31.5 → 39.6 | 28.1 → 26.3 | 72/72 → 72/72 | 62.4 → 61.0 | 65/72 → 63/72 | 71.0 → 65.9 |
| Two players + 3 bots | 6/6 → 5/6 | 129.3 → 33.3 | 85.6 → 19.1 | 67/72 → 60/60 | 130.5 → 53.7 | 59/72 → 53/60 | 309.9 → 59.1 |

One updated three-bot attempt lacked a usable rifle at warm-up. Its reference counterpart had 226 fragment hits and a 309.9 ms second confirmation. Another reference bot volley had 201 fragment hits against 120 on the updated release. Those workload differences make the large drop in the unfiltered bot p95 unreliable. Both attempts are retained in the file. The matched two-grenade comparison above excludes both pairs.

### Checking the nearby result a second time

The first six pairs with a third player showed a slower second confirmation, including in the four pairs with four explosions on both builds. I repeated that scenario for eight more pairs with identical settings. The file numbers the repeat pairs 7 through 14. The comparison above includes both blocks. The repeat was scheduled after seeing the initial result, so the two blocks are shown separately.

| Block | Pairs | Second ms | Follow-up CPU ms | Wait to run ms | Second dispatch ms | Second shots faster | Four-burst pairs | Second with four bursts ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Initial | 6 | 150.5 → 167.5 | 173.2 → 173.8 | 14.7 → 18.9 | 114.7 → 130.9 | 2/6 | 4 | 164.4 → 192.4 |
| Repeat | 8 | 165.9 → 184.9 | 168.4 → 188.0 | 24.1 → 29.2 | 125.6 → 147.6 | 3/8 | 3 | 270.1 → 183.5 |
| Together | 14 | 160.9 → 177.1 | 169.1 → 184.6 | 22.1 → 25.6 | 123.0 → 141.0 | 5/14 | 7 | 177.5 → 183.5 |

The overall slowdown repeated. Within the seven pairs with four explosions each, second confirmations went from 177.5 to 183.5 ms. The direction flipped between blocks and four of those seven individual pairs improved. The measured workload matters. Pair 10 produced 210 fragment hits on the reference and 279 on the candidate. Even when counts agreed in pair 14, with 206 hits apiece, the second shot took 159.6 → 273.2 ms. Of the 273.2 ms, 236.4 ms passed waiting for dispatch and 1.2 ms in the handler itself. The fixed nearby simulation also failed to show a consistent improvement. These data do not isolate the source of the slowdown, so the later changes remain on their own branch.

### Why the first few shots missed

Each timing is a separate median on the new server. Flight includes client scheduling. Dispatch is time waiting to enter the handler. Begin includes entering the writer. Contact here is the collision and physical resolution stage inside the transaction. Tail includes commit and local cleanup. Transaction spans begin through tail. Other overhead includes protocol handling and delivery. The last column subtracts dispatch from each observed shot before counting deadlines. This is an optimistic estimate because different scheduling could change the work itself.

| Layout | Shot | Flight | Dispatch | Begin | Setup | Armour | Contact | Damage | Tail | Transaction | Trigger to reply | Late | Late after subtracting dispatch |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two grenades | 1 | 34.58 | 0.12 | 0.01 | 4.39 | 3.19 | 0.68 | 6.21 | 3.74 | 15.08 | 51.04 | 7 | 7 |
| Two grenades | 2 | 34.55 | 2.56 | 0.00 | 1.28 | 0.86 | 0.23 | 0.11 | 0.22 | 2.09 | 39.70 | 0 | 0 |
| Two grenades | 3–12 | 34.30 | 0.09 | 0.00 | 1.31 | 0.83 | 0.35 | 0.58 | 0.48 | 2.89 | 37.91 | 6 | 6 |
| Nearby | 1 | 34.71 | 0.16 | 0.07 | 10.97 | 7.38 | 0.77 | 6.11 | 4.02 | 22.48 | 58.10 | 14 | 14 |
| Nearby | 2 | 34.36 | 141.02 | 0.00 | 0.91 | 0.71 | 0.15 | 0.07 | 0.10 | 1.27 | 177.07 | 14 | 0 |
| Nearby | 3–12 | 34.20 | 0.10 | 0.00 | 1.06 | 0.73 | 0.22 | 0.10 | 0.17 | 1.58 | 36.66 | 18 | 5 |

The two-grenade result is sensitive to which round is measured. The original release missed on nine first shots, four second shots and three later shots. The new release missed on seven first shots, no second shots and **six later shots**. None of the 13 new misses would meet the deadline by just subtracting dispatch. In four of the seven late opening shots, flight and measured handler CPU alone exceeded 50 ms.

For example, with two people and no bots, pair 6 opened in 65.9 ms. After 34.3 ms of flight, setup cost 14.0 ms including 7.9 ms for armour. Damage took 7.7 ms and the tail took 6.8 ms. A different delay appears in pair 4, shot 6. It took 61.0 ms, with 34.8 ms to submit contact and just 6.3 ms to handle it after 0.1 ms of dispatch wait. Roughly 20 ms lay outside those intervals. Trace socket reception, the outbound queue and client wake-up separately before assigning that gap to the simulation. The server timestamps a reply **after** enqueueing, so another thread may already have delivered it by the time the handler records that stamp.

## Same fights replayed with both builds

The [fixed replays](performance-impact-replays.csv) alternate build order with a warm-up pair, no tracing in the server, CPU 0 and the same initialised body weight on each side. Timings include the primary hit and its entire chain where applicable. Linux scheduler counters can lag a tick, particularly for a short rifle strike. The CPU and wall columns are independent medians. A win is a lower value for the new build within one pair.

| Case | Wall ms | Change | Wall wins | Thread CPU ms | CPU wins |
| --- | ---: | ---: | ---: | ---: | ---: |
| standing | 4.04 → 3.88 | -4.0% | 7/9 | 6.15 → 6.16 | 6/9 |
| stepping | 4.83 → 4.73 | -1.9% | 8/9 | 6.60 → 7.18 | 4/9 |
| turning | 7.48 → 7.61 | +1.7% | 5/9 | 9.27 → 8.45 | 6/9 |
| bare | 49.83 → 48.72 | -2.2% | 5/9 | 50.83 → 49.52 | 3/9 |
| power | 64.07 → 60.24 | -6.0% | 9/9 | 64.96 → 61.95 | 9/9 |
| chain | 82.98 → 77.71 | -6.4% | 10/17 | 84.37 → 78.58 | 10/17 |
| nearby | 165.57 → 160.83 | -2.9% | 7/15 | 163.30 → 161.59 | 7/15 |
| crossfire | 327.97 → 313.89 | -4.3% | 6/11 | 324.81 → 309.00 | 6/11 |

Power armour was faster on both clocks in all nine single-burst pairs. A standalone grenade has no opening rifle projection to reuse. This experiment measures the combined build and cannot assign a specific proportion of the gain to each change. Two grenades took 5.27 ms less at the median, but only ten of 17 individual pairs improved. The nearby median fell 2.9% while the median within-pair change was a **2.4% slowdown**. The crossfire median fell 4.3% with six wins in 11 pairs. Treat the chain improvements as tentative.

The [separate traced replays](performance-impact-stages.csv) time successful fragment transactions only. Each row gives the median of seven sums per release in milliseconds. Neither the opening rifle hit nor the pressure blows contribute to these columns.

| Case | Begin | Setup | Armour within setup | Contact | Damage | Tail |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 0.09 → 0.09 | 8.70 → 7.43 | 5.50 → 4.75 | 12.88 → 13.21 | 33.12 → 33.47 | 6.72 → 6.74 |
| nearby | 0.20 → 0.22 | 20.91 → 21.52 | 14.85 → 15.47 | 28.04 → 28.83 | 35.01 → 35.03 | 19.31 → 19.89 |
| crossfire | 0.42 → 0.45 | 38.89 → 36.88 | 25.71 → 24.56 | 52.93 → 54.43 | 144.19 → 136.77 | 40.20 → 37.92 |

Fragment setup fell 1.27 ms in the two-grenade case and 2.01 ms in crossfire. Nearby setup went up 0.61 ms in the traced series. Here the opening armour handoff is only one event in a chain with hundreds of strikes. A separate bystander still requires their own initial projection. Running the entire nearby replay with tracing gave 155.25 → 160.40 ms, another reason to avoid claiming a reliable benefit there.

### Which part of the detonation consumes CPU?

[Raw detonation traces](performance-impact-detonations.csv) cover nine repeats of each fixed chain in a single process per case. The [extractor](../tools/perf/detonations.py) checks each grenade against its direct children before writing the data. Add the exclusive phases across all grenades, or add only the inclusive spans of roots (`parent=0`). Summing every inclusive time would double-count descendants. A few bookkeeping operations between phases are charged to the adjacent phase. The timer starts at the attempt to break the place. It excludes the preceding owner lookup and the opening shot. No CPU samples are taken inside the writer.

| Replay | Blasts | Break CPU ms | Fragment CPU ms | Pressure CPU ms | Total CPU ms | Total wall ms | Fragment share of CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 2 | 0.00 | 64.34 | 11.99 | 79.99 | 79.61 | 83.3% |
| nearby | 4 | 0.00 | 128.01 | 35.97 | 168.00 | 166.97 | 78.4% |
| crossfire | 4 | 0.00 | 268.03 | 35.92 | 303.99 | 302.87 | 88.2% |

The phase columns are independent medians. The Linux counters often advance in roughly 4 ms steps, so a 0.00 CPU median for breaking the level does not make it free. The summed break intervals took a median 0.90, 0.85 and 0.77 ms of wall time respectively. In crossfire, adding every grenade's inclusive wall time would report **805.25 ms** against a true median of **302.87 ms**.

The pressure phase took a median 35.97 ms of CPU in the nearby case. Even removing all of that work would leave a median **128.01 ms** in the fragment phase alone. The first contact usually has only about 106 ms before the *second* shot's deadline (90 ms between triggers + 50 ms − 34 ms of flight). That budget must also cover the opening rifle wound and the second hit.

### Live CPU costs without bots

The [opening traces](performance-impact-openings.csv) use the new build only. With no other shooter the detonation lines preceding the first completed shot belong to that handler. In the server log for each complete attempt, stop at the first `stats: shot body=1` and sum the exclusive fields on the preceding `stats: detonation` lines. Bots could add unrelated explosions, so those matches are omitted from this breakdown. The number of hits is the sum of the committed fragment counts over the opening chain.

Follow-up CPU includes all work after the reply in the first handler. Total CPU adds the first and second primary handlers. The counters have the same scheduler granularity as in the replays. The available interval is the observed trigger separation plus 50 ms, less the first flight and client scheduling time. It ignores queuing before that first contact, other inputs between rounds and reply delivery. Each column is a median, with positive overrun indicating a missed budget on CPU alone.

| Humans | Openings | Blasts | Hits | Break wall | Fragment CPU | Pressure CPU | Follow-up CPU | CPU incl. both shots | Budget | Median overrun |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 6 | 2.0 | 120.0 | 1.0 | 43.8 | 11.7 | 54.4 | 76.6 | 104.7 | -27.4 |
| 3 | 14 | 4.0 | 267.0 | 1.7 | 145.4 | 35.5 | 184.6 | 202.8 | 104.5 | 96.2 |

The six two-player openings all fit the CPU budget. **All 14 bystander openings exceeded it**, with 206–279 fragment strikes. The median of the individual CPU reductions required to fit is **47.4%**. The fragment phase alone consumed a median 145.4 ms. On the second shot, median dispatch wait reached 141.0 ms, while the median transaction took just 1.27 ms. A faster second transaction by itself has little room to help.

### Body connectivity alone

[Raw timings](performance-impact-sever.csv) use the [standalone checker](../tools/perf/sever.rs). Twelve injuries and shapes, two anchors, 29 thresholds and three crumb limits gave **2,088 exact comparisons** of the retained cells, detached pieces, crumbs and torn cells in order. The timed cases use the hips, threshold three and crumb limit six. Each measurement averages four calls. The two implementations alternate order. The second six cases were originally run with a separate copy of the fixture. The combined tool reproduces the same cell, piece and crumb counts with `--light`.

| Fixture | Median µs | Change | Wins |
| --- | ---: | ---: | ---: |
| whole | 447 → 431 | -3.6% | 17/31 |
| sparse | 605 → 621 | +2.6% | 12/31 |
| punctured | 603 → 608 | +0.8% | 14/31 |
| bisected | 622 → 610 | -1.9% | 19/31 |
| scattered | 617 → 618 | +0.2% | 14/31 |
| overlap | 556 → 446 | -19.8% | 28/31 |
| surface | 735 → 749 | +1.9% | 14/31 |
| crush | 620 → 505 | -18.5% | 27/31 |
| tunnel | 591 → 471 | -20.3% | 27/31 |
| torso | 671 → 699 | +4.2% | 3/31 |
| spread | 694 → 571 | -17.7% | 31/31 |
| other | 501 → 413 | -17.6% | 27/31 |

The dense single-mass cases include local crushing and a narrow tunnel through the body. The torso injury leaves several groups, so it still runs the previous search. It was slower in 28 of 31 pairs. The results support the shortcut for some injuries, with no general speedup established for fragmented bodies.

### Allocator control

[Sampling the timed strike](performance-impact-stacks.csv) across 86 prepared nearby repeats yielded 3,921 stacks on the reference build and 3,472 on the updated build. These samples came from a separate Linux timer probe. On the reference build, about 31% included Fold3 storage, 19% a commit, 16% contact search and 7% the severing walk. These are overlapping stack counts. Just 1.6% of the old stacks and 2.0% of the new ones included the fragment loop outside a strike series. The share involving storage stayed around 31%. Some stacks include both a parent fragment and pressure from a nested grenade. This gives little reason to expect a faster initial ray search alone to halve the chain.

The [allocator probe](performance-impact-heap.csv) ran the earlier release with the normal allocator on the left and jemalloc on the right. The nearby replay was slower in eight of nine pairs and the power armour burst used more CPU in all nine. The server retains its original allocator.

| Reference case | Wall ms | Change | Wall wins | Thread CPU ms | CPU wins |
| --- | ---: | ---: | ---: | ---: | ---: |
| standing | 5.36 → 5.21 | -2.8% | 4/9 | 7.58 → 7.26 | 4/9 |
| stepping | 5.71 → 5.62 | -1.6% | 6/9 | 9.06 → 8.51 | 5/9 |
| turning | 9.00 → 9.52 | +5.7% | 4/9 | 10.85 → 11.49 | 3/9 |
| bare | 48.44 → 49.60 | +2.4% | 5/9 | 49.30 → 52.12 | 4/9 |
| power | 61.29 → 64.45 | +5.2% | 2/9 | 61.45 → 66.87 | 0/9 |
| chain | 101.25 → 101.81 | +0.6% | 5/9 | 100.52 → 102.29 | 5/9 |
| nearby | 179.19 → 186.04 | +3.8% | 1/9 | 179.28 → 185.06 | 1/9 |
| crossfire | 408.61 → 407.05 | -0.4% | 5/9 | 394.08 → 401.74 | 3/9 |

## Verification and next decision

The release build and locked Cargo check passed. The two Python timing tests passed. **327 selected Rust tests passed**, including the new single-mass case, the check that the first fragment sees both armour and tissue removed in the primary write, and a synthetic clock test for children triggered by fragments and pressure. The spawn heat test ran separately. The full suite was not run. The [pre-existing kill-credit failure](performance-aftershock.md#verification) was outside this selection. No scoring changes are included.

Four 16-seed sweeps matched the reference on ordered event and selected state fingerprints and all **16,952 combat log entries**. These cover stationary and articulated targets, nested detonations, local hits and nearby fighters. Exact replay agreement does not test every possible interleaving with human inputs.

**Where to invest next.** On two-grenade openings, measure the hot slices inside damage and setup, starting with the item range read, tissue placement, wounds, piece creation and the write tail. Include repeated rounds against damaged armour. For the larger chains the fragment stage dominates, so prioritize work that applies to every committed strike. A controlled experiment could compare a validated index of still-present cells against the full collision grid layout check, then measure the full volley before retaining it. Keep Fold3's ordered visibility. A rejected hit, a new suit and a respawn must invalidate any accelerated view.

## How to repeat the comparison

Use the same Rust toolchain and client files in both worktrees, with Node 24 for the match clients. Linux CPU numbers below assume cores 0 through 3 are available. Run after other builds finish. `BASE` points at 05d90b5 and `FINAL` at the branch with this report. Use separate target directories. Examples compiled directly with rustc link the same version of the fixture to each library. For the earlier build, the server code and embedded client files are unchanged from 547af1e.

```bash
set -eu
for dir in "$BASE" "$FINAL"; do
  (cd "$dir" && cargo build --locked --release -p duel --lib --bin duel \
    --example perf-primary --example perf-fragments --example perf-chain --example perf-seed)
done
cd "$FINAL"
work=$(mktemp -d)
base="$BASE/target/release"
final="$FINAL/target/release"
for kind in chain primary fragments; do
  rustc --edition=2024 -O -L dependency="$base/deps" --extern duel="$base/libduel.rlib" \
    "game/examples/perf-$kind.rs" -o "$work/$kind-base"
done
rustc --edition=2024 -O -L dependency="$final/deps" --extern duel="$final/libduel.rlib" \
  game/examples/perf-chain.rs -o "$work/chain-final"
compare() {
  CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 0 node tools/perf/fragments.mjs "$@"
}
chain() {
  compare "$work/chain-base" "$work/chain-final" "$@"
}
compare "$work/primary-base" "$final/examples/perf-primary" 9
compare "$work/fragments-base" "$final/examples/perf-fragments" 9
chain 17
chain 15 --nearby
chain 11 --crossfire
for flags in '' --nearby --crossfire; do
  CLASH_STATS=1 chain 7 $flags
  CLASH_STATS=1 CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 0 \
    "$work/chain-final" $flags 9 > "$work/round$flags.log"
done
cat "$work"/round*.log | python3 -B tools/perf/detonations.py
for flags in '--sweep' '--crossfire --sweep' '--nearby --sweep' '--nearby --posed-sweep'; do
  for version in base final; do
    "$work/chain-$version" $flags | grep -E '^(seed=|blow: )' > "$work/$version.events"
  done
  diff -q "$work/base.events" "$work/final.events"
done
volley() {
  WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$base/duel" "$final/duel" "$base/examples/perf-seed" \
    --cadence-ms 90 --pairs 6 "$@"
}
volley --case 2,0,1040 --case 2,3,1040 --close > "$work/two.csv"
volley --nearby > "$work/third.csv"
WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
  python3 tools/perf/volley.py "$base/duel" "$final/duel" "$base/examples/perf-seed" \
  --cadence-ms 90 --pairs 8 --nearby > "$work/repeat.csv"
for f in "$work/two.csv" "$work/third.csv" "$work/repeat.csv"; do
  python3 tools/perf/volley-summary.py --paired "$f"
done
python3 -B -m unittest discover -s tools/perf
cp "$BASE/game/src/sever.rs" "$work/original.rs"
cp game/src/sever.rs "$work/trial.rs"
cp tools/perf/sever.rs "$work/sever.rs"
rustc --edition=2024 -O --cfg split_baseline -L dependency="$base/deps" \
  --extern duel="$base/libduel.rlib" "$work/sever.rs" -o "$work/sever"
taskset -c 3 "$work/sever"
taskset -c 3 "$work/sever" --light
```

For the separate allocator control use the baseline fixture for both sides of `compare`. In the second executable only, export `LD_PRELOAD=/lib/x86_64-linux-gnu/libjemalloc.so.2` before executing the fixture with the same arguments. This probe used CPU 1 and nine pairs per case. The allocator remains unchanged.
