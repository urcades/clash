# Profile-guided optimization for Clash combat

**The compiler cut median simulation time by 17.9% on held-out grenade patterns. It did not deliver consistent 50 ms gameplay.** A controlled replay improved in 31 of 32 cases. In six live duels the median second confirmation improved from 43.4 to 36.9 ms, but the opening hit slowed from 54.0 to 61.0 ms. Only one opening hit on each build arrived within 50 ms.

This pass follows the [Fold3 experiment](performance-fold-feeds.md). The [optional build script](../tools/perf/pgo.sh) trains LLVM on fixed fights and rebuilds the server with that profile. Normal Cargo and Docker builds are unchanged. All times below are from this Linux machine. I tested local Shellshock and simulated combat. I did not deploy the build or measure production or Deathmatch latency.

With an armoured bystander, **no second shot in 16 completed matches** met the target. The three pairs with four explosions on both builds went from 211.9 to 208.0 ms. The much larger benefit in controlled replays does not resolve that queue. Even on the optimized build the median serial CPU cost across all eight bystander matches needs a further 45.5% cut for shot two to have a chance.

## Local multiplayer

The [complete log](performance-pgo-live.csv) contains every attempt, including invalid ones. Each pair uses the same starting positions and kit in the Yard in Shellshock mode. Build order alternates by pair. A stationary shooter aims at belt height, 28.3 m away, with 12 rounds scheduled at 90 ms intervals. The server uses CPUs 0 and 1. WebSocket clients use CPU 3. Each match warms up for 1.8 seconds. Duel is two players. With bots adds three bots. Nearby adds a third armoured player 2.13 m from the target and no bots. No compilation or profiling ran during these measurements.

**First and second** are median times from trigger until the shooter receives the authoritative impact response. A fire acknowledgement alone does not count. Trigger p95 pools all rounds in the group using nearest rank. Contact p95 starts later when the client submits the trajectory, after about 34 ms of simulated flight. A 50 ms trigger deadline leaves about 16 ms for the rest of the work. Shots within one volley are correlated. A response can report a miss. A rejected trigger has no such response and invalidates that volley.

### All complete matches

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Default | 6/6 | 120.0 | 54.0 | 43.4 | 5/6 | 56.9 | 63/72 | 21.4 | 93.2 |
| Duel | PGO | 6/6 | 120.0 | 61.0 | 36.9 | 5/6 | 61.2 | 65/72 | 26.2 | 85.4 |
| With bots | Default | 4/6 | 136.0 | 54.3 | 84.0 | 2/4 | 164.2 | 39/48 | 130.3 | 342.7 |
| With bots | PGO | 5/6 | 120.0 | 50.1 | 36.2 | 4/5 | 51.6 | 55/60 | 17.1 | 181.2 |
| Nearby | Default | 8/8 | 261.5 | 65.4 | 209.6 | 0/8 | 207.4 | 67/96 | 173.2 | 239.0 |
| Nearby | PGO | 8/8 | 271.0 | 63.5 | 183.7 | 0/8 | 183.4 | 72/96 | 149.5 | 236.6 |

In the first bot pair, the default build recorded 211 hits in four bursts and PGO recorded 120 in two. The second response took 342.7 and 36.2 ms respectively. The difference includes different work. Comparing those numbers alone would substantially overstate what the compiler achieved.

Of 40 attempts, 37 produced a complete volley. In three bot matches the client did not find the expected loaded rifle, twice with the default build and once with PGO. Those attempts are in the raw data and excluded from timing calculations. No measured window reported cgroup CPU throttling.

### Matched fights

The [comparison](../tools/perf/volley-summary.py) requires complete runs on both builds. Duel and With bots must have two 60-hit bursts between the first two rifle blows, with 120 fragments completed and timed. Nearby requires four bursts on both sides. Their fragment counts can differ, but all hits must be accounted for. Actual injury patterns still vary with grenade seeds, composition and bot activity.

| Layout | Build | Pairs | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Default | 6 | 120.0 | 54.0 | 43.4 | 5/6 | 56.9 | 63/72 | 21.4 | 93.2 |
| Duel | PGO | 6 | 120.0 | 61.0 | 36.9 | 5/6 | 61.2 | 65/72 | 26.2 | 85.4 |
| With bots | Default | 1 | 120.0 | 53.6 | 43.1 | 1/1 | 53.6 | 11/12 | 19.0 | 53.6 |
| With bots | PGO | 1 | 120.0 | 51.6 | 36.2 | 1/1 | 51.6 | 11/12 | 17.1 | 51.6 |
| Nearby | Default | 3 | 276.0 | 69.3 | 211.9 | 0/3 | 211.9 | 26/36 | 177.0 | 239.0 |
| Nearby | PGO | 3 | 275.0 | 65.9 | 208.0 | 0/3 | 208.0 | 26/36 | 173.6 | 236.6 |

In the six duels, **four second shots got faster**. The median went from 43.4 to 36.9 ms. Both builds met 50 ms in five of six. Across all rounds the count improved from 63 to 65 of 72, but p95 rose from 56.9 to 61.2 ms.

The opening shot deserves its own test. Only one of six met 50 ms on each build. Median trigger to impact rose from 54.0 to 61.0 ms. Median time waiting for dispatch was just 0.11 and 0.35 ms. Median work until the primary reply rose from 17.1 to 22.9 ms, with serving thread CPU rising from 14.8 to 20.8 ms. The faster fixed examples did not predict this result. The next training comparison should include opening hits on fresh connected sessions, while keeping separate held-out live matches.

Only one bot pair met the strict two-burst comparison. Even the three pairs where both matches completed had very different fights. Across those three the median total on dedicated bot threads was 988 → 1,399 ms per 6.5-second window, roughly 15% → 22% of a core. The median p95 gap between bot poses was 64.3 ms on both builds. That small sample does not establish a change in bot cost due to the compiler. It gives no reason to cut bot update frequency.

The median second hit across all Nearby matches went from 209.6 to 183.7 ms. In the three pairs where both builds triggered four bursts, it went from 211.9 to 208.0 ms. PGO won two of those pairs. Both builds confirmed 26 of 36 rounds within 50 ms. This sample is too small to conclude that the change reliably reduces the longest waits.

### What the second hit waited for

Medians over the same matched pairs. Follow-up is time spent on consequences of the first hit after sending its reply. CPU and runnable cover that interval on the serving thread. Dispatch is the second contact's wait from receipt until the start of the handler. Reply is time inside that handler until it enqueues the result. Tail totals the measured fragment commit, hooks and cleanup across the whole match.

| Layout | Build | Pairs | Follow-up | CPU | Runnable | Dispatch | Reply | Tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Default | 6 | 69.2 | 58.5 | 10.0 | 3.0 | 1.8 | 14.4 |
| Duel | PGO | 6 | 57.7 | 50.2 | 6.5 | 0.1 | 2.0 | 10.5 |
| With bots | Default | 1 | 74.6 | 62.5 | 11.9 | 7.5 | 1.8 | 16.4 |
| With bots | PGO | 1 | 73.1 | 46.0 | 27.9 | 0.1 | 1.9 | 18.0 |
| Nearby | Default | 3 | 236.1 | 212.5 | 22.8 | 175.0 | 1.7 | 41.0 |
| Nearby | PGO | 3 | 232.7 | 206.2 | 24.1 | 172.2 | 1.1 | 40.5 |

### Second shot CPU budget

For each complete match, start at the first contact submission. Add 50 ms to the actual interval between triggers and subtract the first shot's flight. This leaves roughly 105 ms. Compare it to the serial CPU time spent on the first and second primary impacts and the first hit's follow-up. This excludes transport, waiting and the second trigger transaction. The last column is the minimum fraction of that work that must come off the serial path to make the deadline, even with zero other overhead. Calculate differences per match, then take medians.

| Layout | Build | Matches | Available ms | Serial CPU ms | Over budget | CPU minus available ms | Minimum cut (%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | Default | 6 | 104.9 | 77.7 | 0 | -26.8 | 0.0 |
| Duel | PGO | 6 | 104.5 | 70.6 | 0 | -33.6 | 0.0 |
| With bots | Default | 4 | 104.4 | 110.4 | 2 | 6.0 | 13.6 |
| With bots | PGO | 5 | 104.7 | 62.7 | 1 | -42.0 | 0.0 |
| Nearby | Default | 8 | 104.9 | 220.1 | 8 | 114.6 | 52.1 |
| Nearby | PGO | 8 | 104.5 | 192.0 | 8 | 87.5 | 45.5 |

On PGO in Nearby trial 4, the second shot took **236.6 ms**. The contact sat for 200.0 ms before dispatch and its handler took another 1.1 ms. The first shot's follow-up occupied the connection for 278.3 ms, including 216.3 ms on CPU and 62.9 ms runnable. Giving that thread an idle core would help but cannot eliminate enough work. In every nearby match, the measured serial CPU time alone exceeded the available budget.

## What changed in the build

[Profile-guided optimization in Rust](https://doc.rust-lang.org/rustc/profile-guided-optimization.html) gives LLVM execution counts from a training run. It can then favor hot code when laying out blocks, inlining functions and optimizing branches. The compiler applies the profile while building the release. The final server does no profile collection. No game rules or database code changed.

The [build helper](../tools/perf/pgo.sh) produces a normal release and a profile-guided release in separate target directories. Both use the pinned Fold3 version and the same source at [3aca31f](https://github.com/urcades/clash/commit/3aca31f8c7e815dcf630476953abbcb449d037b7). Neither uses the optional [Fold3 patches](performance-fold-feeds.md), round tracing or socket reader changes. Both build for the Rust host target explicitly. This keeps build scripts and procedural macros out of the instrumented target. Both use Cargo's local release defaults. The [deployment Dockerfile](../Dockerfile) enables fat link-time optimization and a single code generation unit. These tests do not measure the incremental value of PGO with those settings.

The training set uses the fixed cases in the existing combat examples. It includes 24 repetitions of primary impacts, eight of fragment bursts, six each of the Ring and nearby grenade chains and two of crossfire. The complete programs, including setup, hashing, logging and verification, contribute to the profile. All 16 alternative grenade seeds, pose changes during explosions, live networking and bot matches are held out. The primary impact training already includes stepping and turning.

The [measurement driver](../tools/perf/fragments.mjs) alternates the two builds and discards the first warm-up pair. Percentage changes use the median within-pair change. For seed sweeps take each build's median over repetitions of the same pose and pattern first. Columns showing absolute times are independent medians in milliseconds. A win is a shorter time for PGO. Thread CPU and runnable counters on Linux have limited precision over short intervals.

## Identical combat replays

### Held-out grenade patterns

The [timed sweeps](performance-pgo-varied.csv) compare 16 grenade seeds at two poses. Nearby uses the same stance throughout. Moving alternates articulated fragment poses with standing blast poses. The [driver](../tools/perf/sweep.py) checks the full ordered blow log and selected state and event fingerprints for each execution, including the excluded warm-up. Each pattern ran six timed pairs on CPU 1. The four-burst subset selects the most expensive pattern class.

| Pose | Bursts | Default ms | PGO ms | Elapsed change | Faster | Default CPU | PGO CPU | CPU change | Less CPU |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | all | 155.0 | 133.2 | -14.6% | 15/16 | 154.9 | 133.5 | -14.1% | 16/16 |
| nearby | four | 160.3 | 139.7 | -14.1% | 9/10 | 160.3 | 136.9 | -13.8% | 10/10 |
| moving | all | 163.0 | 131.3 | -19.3% | 16/16 | 163.2 | 133.0 | -17.9% | 16/16 |
| moving | four | 163.3 | 134.0 | -19.3% | 14/14 | 163.6 | 135.1 | -18.2% | 14/14 |
| combined | all | 160.9 | 132.2 | -17.9% | 31/32 | 160.5 | 133.1 | -16.4% | 32/32 |
| combined | four | 163.0 | 136.3 | -15.9% | 23/24 | 163.2 | 136.6 | -15.3% | 24/24 |

**PGO took less CPU in 32 of 32 cases and less elapsed time in 31 of 32.** The median paired reduction was 16.4% for CPU and 17.9% for elapsed time. All 16 moving cases got faster, including all 14 with four bursts. The 192 timed pairs matched on 49,182 ordered blows per build. Four-burst replays still took a median 136.3 ms with PGO, longer than the available time under the second-shot budget even before including the second hit. The replays omit live queueing and are a different workload from the matches above.

### Fixed training cases

[These cases](performance-pgo-fixed.csv) use the same fights as training. Each has 16 timed pairs except crossfire, which has 12. The first three are single rifle hits. Bare and power include 60 fragment hits. Chain, nearby and crossfire include the original impact, fragments and blast pressure. Replays exclude network and projectile flight. They ran on CPU 0 alongside the seed sweeps on CPU 1.

| Case | Default ms | PGO ms | Elapsed change | Faster | Default CPU | PGO CPU | CPU change | Less CPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.3 | 3.6 | -15.7% | 13/16 | 6.0 | 6.3 | +9.9% | 7/16 |
| stepping | 4.8 | 4.6 | -10.4% | 13/16 | 6.5 | 6.0 | -10.2% | 10/16 |
| turning | 7.5 | 6.6 | -12.7% | 15/16 | 9.4 | 9.5 | -0.8% | 8/16 |
| bare | 49.6 | 44.6 | -7.6% | 11/16 | 51.6 | 46.5 | -10.5% | 11/16 |
| power | 63.8 | 58.0 | -11.1% | 12/16 | 65.1 | 58.8 | -8.7% | 12/16 |
| chain | 87.0 | 71.9 | -16.5% | 15/16 | 87.5 | 72.3 | -16.3% | 15/16 |
| nearby | 159.6 | 132.5 | -15.4% | 14/16 | 158.3 | 131.5 | -16.2% | 15/16 |
| crossfire | 360.5 | 307.4 | -13.9% | 10/12 | 349.2 | 297.8 | -13.8% | 11/12 |

### Fragment stages

The [diagnostic pairs](performance-pgo-stages.csv) enable extra timers on both builds. These are separate measurements. Each of the first four columns totals the stage across all fragment strikes in the replay, then takes medians. Arrows run from default to PGO. The full replay includes additional work such as the rifle shot and pressure damage.

| Case | Setup | Contact | Damage | Tail | Default ms | PGO ms | Change | Faster |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 8.8 → 6.3 | 13.3 → 12.3 | 33.2 → 28.6 | 6.7 → 5.1 | 80.9 | 69.2 | -16.2% | 7/8 |
| nearby | 22.7 → 17.6 | 30.4 → 27.4 | 36.6 → 31.1 | 19.5 → 14.3 | 164.7 | 137.4 | -17.7% | 8/8 |
| crossfire | 39.9 → 29.7 | 58.7 → 50.6 | 151.0 → 135.1 | 40.1 → 28.3 | 349.7 | 308.1 | -10.9% | 6/8 |

The nearby fight shows why optimizing across the program helps. Median setup fell by 5.1 ms, contact by 3.0 ms, damage by 5.5 ms and the commit tail by 5.2 ms. The total median saving in this diagnostic was 27.3 ms. Those stage medians need not add up to the total. Blast pressure and primary hits do additional work. In crossfire, damage alone still takes 135.1 ms across the fragments.

The fixed tests also got faster in median elapsed time on all eight workloads. The standing shot was the exception for median CPU cost. Counters on those very short impacts can include time outside the measured wall-clock interval. The improvement on long replays is much clearer.

## Deployment decision

Keep the build helper optional. It is the first change to try against the actual Docker build settings. Compare the production release profile with the same profile plus PGO, using the same toolchain, game assets and Fold3 pin. Train on representative matches with graceful profile collection as well as replays. Keep the live tests, moving poses and different grenade seeds out of training. Include ordinary Deathmatch alongside Shellshock. Confirm the gains on deployment hardware before changing the build.

A four-burst fight still needs more than a compiler change. In the fixed nearby replay, fragment contact search takes about 27 ms after PGO. Eliminating **all** that work would bring the 137 ms diagnostic replay down to about 110 ms, before any cost for shot two. That is already over the roughly 105 ms serial budget. Parallel search alone is an unlikely solution. Profile damage, setup, pressure and the remaining transaction work together. Any work done ahead of time must recheck the target's pose and surviving equipment after earlier strikes. Confirming shot two before lethal injuries or disarmament take effect would change gameplay.

## Validation and cost

- Both release servers include the same checked-in WebAssembly, blood and voxel clients. The new control, PGO build and prior reference matched all **16,952 ordered blow entries** and replay signatures across 64 cases. Each of the Ring, nearby, crossfire and moving tests uses 16 seeds. These checks cover the sampled outcomes. They cannot establish identical results for every fight.
- The instrumented run completed 102 fixed cases with stable output for each case. Three raw profile files merged into one profile with 67,991 functions. The compiler emitted no profile mismatch warnings. The unstripped Linux executable grew from 78,446,560 to 78,648,712 bytes. The instrumented binary, training logs and compiler profile are build artifacts and are excluded from Git.
- Training requires an extra instrumented compilation and replay step. The helper also builds the control for comparison. Build times here overlapped other work and give no reliable estimate of deployment build cost. This was a release replay and multiplayer check. I did not run the full game suite under PGO.

## Reproduce the build and checks

I used Node 24, Rust 1.93.1, LLVM 21.1.8 and Python 3.12 on one Linux cloud host. To reproduce the measured source exactly, run from a clean checkout of [1743059](https://github.com/urcades/clash/commit/1743059) with its matching client. Using the helper on a later revision includes any later game changes. The helper requires a fresh output directory, a complete Cargo cache and the LLVM tools for the active compiler. Regenerate the profile after changing the source or compiler. The helper runs the build steps sequentially. I ran the independent control and training builds in parallel and used the equivalent single Rust flag via `RUSTFLAGS`. For the live tests I reused the same saved seed executable for both programs.

```bash
set -euo pipefail
rustup component add llvm-tools-preview
cargo fetch --locked
cargo build --locked --offline --release -p duel --example perf-seed
work=$(mktemp -d)/pgo
bash tools/perf/pgo.sh "$work"
host=$(rustc -vV | sed -n 's/^host: //p')
before="$work/control/$host/release"
after="$work/target/$host/release"
export CLASH_REPLAY_SESSION=1
for flags in '--sweep' '--crossfire --sweep' '--nearby --sweep' '--nearby --posed-sweep'; do
  for dir in "$before" "$after"; do
    "$dir/examples/perf-chain" $flags | grep -E '^(seed=|blow: )' >"$dir/events"
  done
  diff -q "$before/events" "$after/events"
done
export CLASH_REPLAY_SCHED=1
taskset -c 1 python3 -B tools/perf/sweep.py "$before/examples/perf-chain" \
  "$after/examples/perf-chain" --pairs 6 >"$work/sweeps.csv" &
sweep=$!
compare_case() {
  local name=$1 binary=$2
  shift 2
  taskset -c 0 node tools/perf/fragments.mjs "$before/examples/perf-$binary" \
    "$after/examples/perf-$binary" "$@" >"$work/$name.csv"
}
compare_case chain chain 16
compare_case nearby chain 16 --nearby
compare_case crossfire chain 12 --crossfire
compare_case primary primary 16
compare_case single fragments 16
for test in chain nearby crossfire; do
  flags=()
  if [ "$test" != chain ]; then flags=("--$test"); fi
  CLASH_STATS=1 compare_case "$test-stages" chain 8 "${flags[@]}"
done
wait "$sweep"
unset CLASH_REPLAY_SESSION CLASH_REPLAY_SCHED
run_layout() {
  local name=$1
  shift
  WARMUP_MS=1800 PORT=19856 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 -B tools/perf/volley.py "$before/duel" "$after/duel" \
    target/release/examples/perf-seed --cadence-ms 90 "$@" >"$work/$name.csv"
  python3 -B tools/perf/volley-summary.py "$work/$name.csv" --budget --paired
}
run_layout two --pairs 6 --case 2,0,1040 --case 2,3,1040 --close
run_layout third --pairs 8 --nearby
```
