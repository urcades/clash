# How much of a four-grenade stall can we remove?

The [final comparison](performance-aftershock.md) tests delayed moving-target claims, reduces repeated blast pressure work and separates startup cost from connected gameplay. It includes another 32 live Shellshock attempts.

**Two-grenade volleys got faster. A four-grenade chain can still block the shooter for hundreds of milliseconds.** In nine matched two-grenade pairs in local Shellshock, median second-shot confirmation fell from **53.7 to 38.2 ms**. Eight of nine pairs got faster. Over all 108 rounds per build, 89 → 96 confirmed within 50 ms of the trigger, and 107 → 108 within 50 ms of submitting the trajectory. The p95 from the trigger improved from 66.2 to 57.7 ms. The first impact remains expensive.

Adding a nearby fighter with two more grenades produced a much harder test. Every second shot across 20 runs missed the 50 ms trigger deadline. With that layout the slowest confirmation on the revised server took **380.7 ms**. The spike occurred with no bots. The fixed replays show lower simulation cost, but the live results do not establish a reliable reduction in the longest waits.

## Reproducing the 496 ms confirmation

The [previous trace](performance-burst-cpu.md#a-half-second-delay-round-by-round) showed a 495.8 ms trigger-to-confirmation delay on the second round. Its own server handler needed 1.5 ms. It waited 453.6 ms because the previous handler and four explosions still occupied the connection. This pass targets the cost of that ordered work.

The new [nearby replay](../game/examples/perf-chain.rs) sets up the same rifle, 1,040 mm aim, 28.3 m shot, fighter build and armour. The opening impact has the same momentum (6,171), cuts 13 ceramic cells, marks 31 more and detaches 3,267 tissue cells. The original trace lacks the bystander's exact pose and grenade seeds. I estimated the stance from the explosion positions and used a fixed strike time. The result has **276 fragment hits**, compared with 275 in the original fight, plus eight pressure hits and the rifle strike. Matching the opening injury and hit count closely makes this a useful stress case. It cannot reproduce the original scheduler delays.

### Fixed shots on one CPU

The [96 paired comparisons](performance-surge-replays.csv) use alternating release builds on CPU 0 after a warm-up. Each timer starts just before the authoritative strike and stops when the resulting explosions have finished. It excludes world creation, firing, flight, networking and verification. Standing, stepping and turning are single rifle impacts without explosions. Bare and power have one 60-hit burst. Chain is the Ring test with two bursts. Crossfire puts both fighters only half a metre apart in the Yard, with 480 fragment hits.

| Replay | Median ms | Change | Faster pairs | Session CPU ms | CPU wins | Runnable wait ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.18 → 4.52 | +8.0% | 2/9 | – | – | – |
| stepping | 4.86 → 4.88 | +0.3% | 5/9 | – | – | – |
| turning | 7.79 → 7.70 | -1.1% | 6/9 | – | – | – |
| bare | 51.76 → 50.70 | -2.0% | 6/11 | – | – | – |
| power | 65.01 → 64.05 | -1.5% | 7/11 | – | – | – |
| chain | 98.07 → 86.70 | -11.6% | 13/15 | 99.28 → 88.29 | 13/15 | 1.30 → 1.27 |
| crossfire | 376.00 → 338.13 | -10.1% | 12/13 | 371.84 → 335.38 | 13/13 | 5.05 → 4.87 |
| nearby | 332.82 → 309.80 | -6.9% | 14/19 | 323.92 → 307.60 | 14/19 | 2.83 → 2.67 |

The repeated explosions benefited most. Compared with the previous build the same chain completed 11.37 ms sooner in the Ring, 37.87 ms sooner in crossfire and 23.02 ms sooner in the nearby case. The smaller CPU savings in the nearby case and variation between runs are reasons to avoid treating the wall-clock difference as guaranteed. A single burst gave little improvement. The standing rifle impact **regressed by 0.34 ms**, with only two wins in nine pairs. Keep it as a regression check.

### Where the time went

[Separate instrumented runs](performance-surge-stages.csv) record each committed fragment exactly once, even when a detonation interrupts another burst. Setup includes armour. The transaction tail runs from leaving the write closure through commit. Outside covers everything left in the replay after subtracting entry, setup, contact, damage and tail for the fragments. It includes the opening shot, preparing the burst, pressure blows and cleanup. Columns are medians across seven pairs per legacy case and nine nearby pairs. CPU covers the whole sequence. The other columns are elapsed time.

| Replay | Setup | Of which armour | Contact | Damage | Transaction tail | Outside fragments | CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 11.45 → 9.13 | 7.03 → 5.82 | 16.70 → 13.71 | 36.35 → 35.12 | 6.90 → 7.37 | 29.15 → 23.46 | 98.53 → 89.63 |
| crossfire | 52.43 → 36.11 | 34.92 → 23.02 | 73.02 → 55.88 | 139.50 → 139.18 | 36.74 → 38.15 | 75.21 → 66.94 | 377.85 → 344.06 |
| nearby | 29.32 → 22.46 | 19.62 → 15.82 | 34.58 → 31.40 | 37.66 → 37.62 | 19.93 → 20.57 | 220.67 → 189.27 | 340.75 → 298.87 |

Crossfire spent 16.32 ms less preparing fragments and 17.14 ms less finding contacts. Nearby, most of the time is outside the fragment timers. The residual fell by 31.40 ms in this sample and still takes 189.27 ms. The transaction tail increased slightly on all three tests. Spending zero time on those fragment commits alone would still leave the nearby chain far beyond the next shot's deadline. The samples here differ from the uninstrumented ones above, and medians of components need not add to the median of the total.

## Live Shellshock, 28.3 metres

At the current 850 m/s velocity the close flight takes about 34 ms. That leaves about 16 ms to process and deliver an answer within 50 ms from the trigger. These local WebSocket tests use the full server. The [timing definitions](#what-the-measurements-mean) explain the two clocks and how the matched pairs are chosen.

### Matched workloads

The bystander row includes only pairs with four completed explosions on both sides. The other rows require two explosions and exactly 120 fragment hits per run.

| Trial | Pairs | Fragment hits | First contact | First from trigger | Second contact | Second from trigger | Second ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 3 | 273.0 → 248.0 | 13.4 → 13.1 | 48.2 → 47.3 | 173.1 → 167.6 | 208.4 → 201.9 | 0/3 → 0/3 | 208.4 → 293.0 | 27/36 → 25/36 |
| Two players | 5 | 120.0 → 120.0 | 29.5 → 22.5 | 64.9 → 57.7 | 18.9 → 2.7 | 52.9 → 37.2 | 2/5 → 4/5 | 66.2 → 57.7 | 50/60 → 53/60 |
| Two players + 3 bots | 4 | 120.0 → 120.0 | 23.4 → 16.6 | 58.1 → 50.7 | 22.9 → 8.0 | 57.7 → 42.8 | 1/4 → 3/4 | 61.6 → 57.3 | 39/48 → 43/48 |

| Trial | Pairs | Follow-up | Follow-up CPU | Runnable wait | Second fire dispatch | Second contact dispatch | Second handler |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 3 | 241.4 → 240.9 | 223.2 → 209.3 | 16.6 → 30.4 | 206.3 → 198.0 | 171.3 → 164.0 | 1.3 → 1.5 |
| Two players | 5 | 79.5 → 62.4 | 67.1 → 57.1 | 9.4 → 5.6 | 49.4 → 31.5 | 16.1 → 0.1 | 2.1 → 2.3 |
| Two players + 3 bots | 4 | 83.1 → 71.4 | 65.1 → 61.1 | 19.0 → 9.5 | 54.0 → 37.1 | 16.7 → 5.3 | 2.1 → 2.0 |

In the two-grenade pairs, the median wait for second contact dispatch fell from 16.5 to 0.1 ms. The individual second-shot improvements had a median of 9.7 ms. The follow-up from the first shot took 79.5 → 66.1 ms, including 67.1 → 58.9 ms of session CPU. Some of the gain reflects better scheduling in this sample. The three-bot pairs had similar bot pose timing, with the median of per-run p95 gaps at 64.8 → 64.7 ms.

### Which shots need work?

These are the same nine two-grenade pairs. Subtracting dispatch time from each round gives a useful diagnostic, subject to clock and measurement error. It assumes everything else stays fixed. It is not a benchmark of a different scheduler.

| Rounds | Replies per build | Missed 50 ms | Still late after subtracting dispatch | Flight and client scheduling | Dispatch | Handler | Handler CPU | Runnable wait | From trigger p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| First | 9 | 9 → 7 | 9 → 7 | 35.0 → 34.4 | 0.2 → 0.1 | 24.5 → 20.8 | 20.6 → 16.5 | 3.3 → 2.0 | 71.1 → 65.6 |
| Second | 9 | 6 → 2 | 0 → 0 | 34.5 → 34.6 | 16.5 → 0.1 | 2.1 → 2.2 | 1.8 → 1.7 | 0.1 → 0.1 | 109.2 → 59.8 |
| 3–12 | 90 | 4 → 3 | 4 → 3 | 34.6 → 34.3 | 0.1 → 0.1 | 3.3 → 3.1 | 2.9 → 2.9 | 0.2 → 0.2 | 42.1 → 42.3 |

Seven of nine first confirmations on the revised build arrived late, even though the initial dispatch took only 0.1 ms at the median. The opening handler itself took 20.8 ms, already more than the roughly 16 ms left after flight. Both late second shots would fit if dispatch were free. The ten subsequent shots usually have enough time, with three misses out of 90. These are different problems to solve.

### Every complete volley

| Trial | Completed | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger | Slowest confirmation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bystander | 10/10 → 10/10 | 191.2 → 199.0 | 158.0 → 167.6 | 98/120 → 98/120 | 192.6 → 201.9 | 84/120 → 85/120 | 278.0 → 380.7 |
| Two players | 5/5 → 5/5 | 43.2 → 30.4 | 30.9 → 22.5 | 60/60 → 60/60 | 66.2 → 57.7 | 50/60 → 53/60 | 73.0 → 65.6 |
| Two players + 3 bots | 6/8 → 7/8 | 98.5 → 54.8 | 65.7 → 25.9 | 68/72 → 82/84 | 99.9 → 61.0 | 58/72 → 74/84 | 274.3 → 152.0 |

All 20 bystander trials completed. The revised build got the second confirmation back sooner in six of ten pairs. The median moved from 202.8 to 193.7 ms but p95 over the entire volley got worse. There were four opening bursts in three reference trials and six revised trials. The median number of fragment hits was 209 → 246.5. The three pairs with four bursts on both sides also had different hit counts. Their sample is too small to conclude the revised build causes or prevents these spikes.

Three bot trials were incomplete. On the reference build one shooter lacked a rifle at warm-up and another flinched. On the revised build one shooter was no longer holding a gun. None of the 43 valid measurement windows recorded CPU quota throttling.

### How one explosion chain delayed four subsequent shots

In [bystander pair 6 on the revised server](performance-surge-stall.txt), the first round got back within 50 ms. Its four bursts then delivered 278 fragment hits. The session spent 420.5 ms finishing that first handler, including 319.1 ms on CPU and 100.9 ms waiting to run. No bots were present. The following values come from the shooter, with times in milliseconds.

| Round | Fire acknowledgment | Contact dispatch wait | Contact handler | Contact reply | From trigger |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 0.7 | 0.1 | 12.7 | 13.1 | 47.3 |
| 2 | 379.7 | 345.1 | 1.5 | 346.9 | 380.7 |
| 3 | 291.6 | 256.8 | 1.3 | 258.5 | 293.0 |
| 4 | 204.5 | 169.8 | 0.9 | 171.2 | 205.6 |
| 5 | 116.8 | 82.8 | 1.1 | 84.5 | 118.4 |
| 6 | 28.6 | 0.0 | 1.0 | 1.1 | 35.0 |

Dispatch accounts for 345.1 of the second contact's 346.9 ms. Sending an earlier receipt for each queued trigger alone would leave all four hit confirmations late. Even giving this thread every time slice would still leave about 319 ms of computation after the first reply.

Fragment strikes in this trial spent 43.4 ms in setup, 54.4 ms in contact, 134.6 ms in damage and 96.8 ms returning from the write closure through commit. Those wall times include interruptions. The 29.9 ms of armour work are included in setup. The nested explosion durations in the server log overlap, so adding them double counts work.

## How the server shares work

The first impact replies after its transaction commits. The same session then resolves every detonation it triggered, in order. If that work runs past the next input, the next input waits. This preserves consequences such as a blast damaging a hand and making its owner drop a gun before the next trigger. Queue time can exceed the actual cost of judging a hit many times over.

- **Share geometry through a chain.** Previously each target in each explosion created its own projection, then pressure started over. Now [the outer call](../game/src/grenade.rs) owns [one set of buffers per affected fighter](../game/src/strike.rs) through all its nested fragment and pressure hits. A second fighter can be struck while the first fighter's fragments are still resolving. When the first resumes, its projections absorb all committed changes, including damage from the intervening blast.
- **Reposition surviving cells.** [Fragments](../game/src/pose.rs) can see the last reported moving pose while blast pressure uses the standing stance. Each changed pose recomputes cell centres from integer bone coordinates using the same floating-point operations as a fresh scan. This avoids cumulative drift. The [armour projection](../game/src/strike/fragment_armour.rs) still checks the suit, heavy pieces, tuning, materials and cell order. Unsupported inserts, inconsistent changes or missing buffers trigger fresh reads. A rejected write cannot install speculative damage.
- **Use existing Fold3 counts.** [Weapon wear](../game/src/items.rs) previously decoded all remaining weapon cells to discover whether the weapon had lost a tip or mass. A full model has unique indices. Either all cells fit, including the tip, or the model does not match and the ordinary rules keep the original shape. Empty and overfull sets also leave the shape unchanged. The existing material count view answers these cases. Partial models still pay for the full calculation plus one count query. The same count helper serves armour strap checks.
- **Read hands and stowed gear once.** [Equipped weapon checks](../game/src/wield.rs) derive grip from both live hand rows. A single-target fragment reuses the current strike's inventory to rule out an absent stowed weapon. Settling injuries can drop a held item at this stage but cannot add a stowed one. If something is stowed, the check still uses the live transaction. Grip and consciousness after damage still use current capabilities.

The changes require no new database schema or background worker. Each strike remains its own Fold3 transaction. No lock spans strikes. Memory is retained for the affected fighters, at most six, until the chain ends. Each fighter's subscription can receive changes for other fighters, so dense fights may pay more change decoding and temporarily hold more memory. The benchmark did not measure peak resident memory. No projectile speeds, damage thresholds, input ordering, networking protocol, graphics or bot behaviour changed.

## What the measurements mean

[The live trials](performance-surge-final.csv) alternate two release servers on Linux loopback. Each new Yard runs on logical CPUs 0 and 1, with its WebSocket clients on CPU 3 and 1.8 seconds of warm-up. The shooter fires 12 rifle rounds at a requested 90 ms interval. The first path aims 1,040 mm above the target's feet and each successive aim rises 15 mm. A trigger acknowledgment reports acceptance. A **contact** starts when the client submits its trajectory after flight. A **confirmation** starts at the trigger. Both end when the client receives the authoritative trajectory result, which may also report a miss. No browser frame, wide-area network delay or production traffic is included.

Both standard seats use the same 28.3 m shot. The third-seat stress test adds a stationary, armoured rifleman with two grenades 2.13 m from the target. The clients send poses and only the first client fires. The seed executable fixes stance and equipment selection. Scattered loot, clock-based fragment directions, scheduler load, bot movement and injury outcomes still vary. A valid run requires the expected poses, all 12 trigger and contact replies, all 12 corresponding handler traces, a target change and no errors. The raw file retains failed attempts.

For the new layout, a matched pair requires four logged explosions before the first shooter handler finishes, with the sum of those hits equal to both the complete and timed fragment counts for the trial. The number of fragments can differ. For standard seats both builds must report two 60-hit bursts after the first impact and exactly 120 completed and timed hits. Bots can generate unrelated hits, so the first handler's follow-up time is important even in this group. A pair enters a matched table only when both sides qualify for that workload.

Times are in milliseconds. Each arrow compares the previous server with the revised server. Per-position times and counts of fragments are medians. The p95 columns use nearest rank over the relevant pooled rounds. Shots in a volley are correlated. CPU and runnable wait are per-session-thread counters from Linux and can lag a scheduler tick. All timed tests ran serially without a competing build or profiler. The preliminary check of the new seating layout during compilation was excluded from timing.

## Correctness checks

The release builds produced the same selected state and ordered event fingerprints on every timed pair. The larger replays subscribe to the strike stream so that the comparison also includes strikes evicted from the 256-record history. An additional 64 scenarios varied the fragment seeds. All fingerprints and all 16,952 `blow:` lines matched in sequence. The moving variant feeds a bent leg and rotated torso into the fragment pose while blast pressure continues to use the standing stance.

| Seed sweep | Scenarios | One burst | Two bursts | Three bursts | Four bursts | Matching combat entries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Ring | 16 | 1 | 15 | 0 | 0 | 1,907 |
| Close crossfire | 16 | 0 | 0 | 8 | 8 | 6,848 |
| Nearby riflemen | 16 | 0 | 3 | 3 | 10 | 3,881 |
| Nearby, articulated | 16 | 0 | 0 | 2 | 14 | 4,316 |

The selected Rust suite had **276 passes**, 10 ignored and 1,183 filtered out. It covers gear damage and repair, mismatched models, stowed shields, dropped weapons, changing poses, interleaved commits, rejected writes, grenades, guns and injury calculations. The reference and candidate use the same client WebAssembly and scripts. Previously archived volley and affinity summaries remained byte-identical with and without pairing. These checks cannot establish equivalence on every possible fight or quantify live Deathmatch performance.

## How to repeat the tests

Use separate checkouts of [944bc57](https://github.com/urcades/clash/commit/944bc57) and [7e79fb1](https://github.com/urcades/clash/commit/7e79fb1) as `BASE` and `NEW_TREE`. Run from the checkout containing this report. Both releases used Rust 1.93.1, Node 24.24.0, the same WebAssembly and locked Fold3 dependency. The commands below compile the new chain fixture against each release library, so the previous game code runs the exact same scenario. Adjust CPU IDs and the port to the host.

```bash
scratch=$(mktemp -d)
for tree in "$BASE" "$NEW_TREE"; do
  (cd "$tree" && cargo build --release --locked -p duel --lib --bin duel \
    --example perf-primary --example perf-fragments)
done
old="$BASE/target/release"
new="$NEW_TREE/target/release"
fixture() {
  rustc --edition=2024 -O -L dependency="$1/deps" --extern duel="$1/libduel.rlib" \
    "$NEW_TREE/game/examples/perf-$2.rs" -o "$scratch/$3"
}
fixture "$old" chain before
fixture "$new" chain after
fixture "$old" seed seed
sweep() {
  local label=$1
  shift
  for build in before after; do
    "$scratch/$build" "$@" | grep -E '^(seed=|blow: )' > "$scratch/$build-$label"
  done
  diff -u "$scratch/before-$label" "$scratch/after-$label"
}
sweep ring --sweep
sweep crossfire --crossfire --sweep
sweep nearby --nearby --sweep
sweep moving --nearby --posed-sweep

compare() {
  taskset -c 0 node tools/perf/fragments.mjs "$@"
}
compare "$old/examples/perf-primary" "$new/examples/perf-primary" 9
compare "$old/examples/perf-fragments" "$new/examples/perf-fragments" 11
chain() {
  CLASH_REPLAY_SCHED=1 compare "$scratch/before" "$scratch/after" "$@"
}
chain 15
chain 13 --crossfire
chain 19 --nearby
CLASH_STATS=1 chain 7
CLASH_STATS=1 chain 7 --crossfire
CLASH_STATS=1 chain 9 --nearby

volley() {
  WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$old/duel" "$new/duel" "$scratch/seed" \
    --cadence-ms 90 "$@"
}
volley --pairs 10 --nearby > "$scratch/third.csv"
volley --pairs 5 --case 2,0,1040 --close > "$scratch/near.csv"
volley --pairs 8 --case 2,3,1040 --close > "$scratch/battle.csv"
python3 tools/perf/volley-summary.py --paired docs/performance-surge-final.csv
python3 tools/perf/volley-summary.py docs/performance-surge-final.csv
```

Either summary command also accepts a new individual trial file. The new `--nearby` option requires the updated seed helper. It rejects configurations other than three clients and zero bots. Existing archived files continue to use the original summary columns.

## What the CPU profile adds

I ran the nearby case 36 times in one process per release, sampling CPU stacks with a temporary Linux process timer and native backtraces during the shot. A fragment can trigger a nested pressure wave, and vice versa. I assigned each stack to its innermost strike type. Of 1,697 samples on the revised release, 1,103 were in fragment strikes and 450 in blast pressure. **218 of the 450 pressure samples were in the grid contact search.** Fold3 commit appeared in 189 fragment samples and 76 pressure samples. These counts are directional. They come from a separate diagnostic and cannot be added to the wall times above.

The sample also revealed a difference between the fixture and live play. The nearby replay uses three fighters with a non-default build. A fresh process can generate the default body for the first time while [finding the rows at a joint](../game/src/sever.rs). In contrast, [a live connection](../game/src/session.rs) already checks the [default weight](../game/src/build.rs) while sending the initial figures. The replay launcher warms up with separate processes. Each timed run can still pay this cost. This helps explain why “outside fragments” looks so large in that fixture and why it would be a mistake to count the entire residual as pressure.

Two actions follow from this profile. Compare pressure sweeps with and without overlapping grid visits while keeping exact contact order. For the live case, measure newly connected fighters separately from warmed ones. Retain a cold comparison as well, since startup cost matters even when it happens before the first trigger.
