# Does reusing collision and fracture data get the next shot under 50 ms?

**Keep the combat changes experimental.** Reusing existing grids skipped over two million address comparisons in one fight. That saving did not translate to a consistent reduction across the 32 combinations of pose and fragment pattern. Both candidates were faster than the integrated server on 17 of 32 combinations, with a median paired improvement under 1%.

**None of 18 second shots with an armoured bystander met 50 ms.** In ordinary duels the combined build met that goal on six out of six second shots. It lost ground in the matched bot fights. Across all complete volleys the combined build delivered 184/216 confirmations by the deadline, compared with 183/216 on base. Its pooled p95 rose from 88.7 to 104.4 ms. The workloads were uneven, especially with the bystander.

The [original half-second wait](performance-burst-cpu.md#a-half-second-delay-round-by-round) and these new matches all involve queued shots. The live fights vary in fragment count, so the earlier worst case cannot serve as the denominator of a speedup. The comparisons below use a contemporary control.

The code and measurements are on [perf/clash-burst-reuse](https://github.com/urcades/clash/tree/perf/clash-burst-reuse). The separate [grid](https://github.com/urcades/clash/tree/perf/clash-blast-search) and [fracture](https://github.com/urcades/clash/tree/perf/clash-break-reads) branches allow independent follow-up.

### Which builds are in the tables?

- **base** is [5c3b195](https://github.com/urcades/clash/commit/5c3b195), the integrated performance branch before this experiment.
- **reuse** is [db5f8e3](https://github.com/urcades/clash/commit/db5f8e3), with collision grids and placed tissue reused when their inputs are unchanged.
- **both** is [d45b815](https://github.com/urcades/clash/commit/d45b815), adding [shared fracture checks](https://github.com/urcades/clash/commit/af8d10f) to reuse. The comparison with reuse tests the incremental effect of that change. There is no fourth, fracture-only benchmark.

The [driver](../tools/perf/fold-feeds.py) accepts custom build labels and runs all six orders. The subsequent [debug assertion and comment](https://github.com/urcades/clash/commit/64ac80e) document that each cached strike has one posed target. All timing runs used ordinary release builds.

## Live Shellshock

[Full match records](performance-burst-reuse-live.csv) include every attempt. Each of the three layouts runs six triplets, one in each build order. The server has logical CPUs 0 and 1. The WebSocket clients run on CPU 3. The local Yard match fires 12 rounds at 90 ms intervals from 28.3 m away after a 1.8 s warm-up. Duel has two players. With bots adds three bots to those two players. Nearby adds a stationary armoured rifleman 2.13 m from the target, with no bots.

The clock starts at the trigger and ends when the client receives the authoritative impact result. Contact time starts later, at trajectory submission. The approximately 34 ms simulated flight leaves about 16 ms for the rest of a 50 ms response. A trigger acknowledgement alone doesn't qualify. All times are milliseconds. The first and second columns show medians of individual positions. The p95 uses nearest rank over all rounds in the stated group. Shots within a volley are correlated.

### Every complete match

| Layout | Build | Complete | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6/6 | 120.0 | 63.6 | 43.1 | 5/6 | 66.2 | 63/72 | 30.3 | 75.8 |
| Duel | reuse | 6/6 | 120.0 | 66.2 | 44.4 | 5/6 | 67.3 | 59/72 | 32.2 | 79.7 |
| Duel | both | 6/6 | 120.0 | 55.1 | 38.4 | 6/6 | 55.0 | 66/72 | 20.3 | 68.2 |
| With bots | base | 6/6 | 120.0 | 52.4 | 41.1 | 5/6 | 56.4 | 66/72 | 21.9 | 139.3 |
| With bots | reuse | 5/6 | 120.0 | 51.4 | 36.8 | 5/5 | 49.6 | 57/60 | 16.0 | 60.7 |
| With bots | both | 6/6 | 120.0 | 53.8 | 43.9 | 5/6 | 54.2 | 64/72 | 19.4 | 66.9 |
| Nearby | base | 6/6 | 232.0 | 56.7 | 175.6 | 0/6 | 177.6 | 54/72 | 143.4 | 261.1 |
| Nearby | reuse | 6/6 | 240.0 | 51.7 | 153.5 | 0/6 | 151.0 | 55/72 | 116.6 | 235.6 |
| Nearby | both | 6/6 | 277.0 | 59.1 | 201.4 | 0/6 | 196.9 | 54/72 | 163.1 | 209.1 |

Fifty-three of 54 matches completed. In trial two with bots on reuse, the client could not find an equipped rifle at the start of the volley. The server logged a bot striking the shooter four times during warm-up. The timing summaries exclude this incomplete attempt. No complete volley recorded CPU quota throttling.

Nearby includes different combinations of two, three or four explosions. Every one of its 18 second shots missed 50 ms. The combined build triggered four explosions five times, compared with three on each of the other builds. Treat the lower median for reuse and higher median for both as observations from this workload mix.

### Comparable workloads across all three builds

For the first two layouts, all three matches in a triplet must record exactly two 60-hit bursts and 120 completed and timed fragment hits. Nearby requires all three to record four bursts, with all hits accounted for, and permits different counts. The [existing workload definitions](../tools/perf/volley-summary.py) still apply. This table takes the intersection of **all three** builds. Pairwise reports may therefore show more matches. Gear and starting positions are controlled. The time of the hit changes the fragment directions, and live injuries and bot activity vary.

| Layout | Build | Triplets | Fragment hits | First | Second | Second ≤50 | Trigger p95 | Trigger ≤50 | Contact p95 | Slowest |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 120.0 | 63.6 | 43.1 | 5/6 | 66.2 | 63/72 | 30.3 | 75.8 |
| Duel | reuse | 6 | 120.0 | 66.2 | 44.4 | 5/6 | 67.3 | 59/72 | 32.2 | 79.7 |
| Duel | both | 6 | 120.0 | 55.1 | 38.4 | 6/6 | 55.0 | 66/72 | 20.3 | 68.2 |
| With bots | base | 5 | 120.0 | 52.2 | 39.8 | 5/5 | 49.2 | 57/60 | 14.1 | 62.3 |
| With bots | reuse | 5 | 120.0 | 51.4 | 36.8 | 5/5 | 49.6 | 57/60 | 16.0 | 60.7 |
| With bots | both | 5 | 120.0 | 53.5 | 45.4 | 4/5 | 52.7 | 55/60 | 18.5 | 56.4 |

The following medians use the same matched triplets. Follow-up measures the opening handler's remaining work after its impact reply. Runnable is time waiting to run on a CPU during that work. Dispatch runs from receiving the next contact to entering its handler. Tail sums fragment commit and cleanup time across the match, which can include bot activity.

| Layout | Build | Triplets | Follow-up | CPU | Runnable | Second dispatch | Second handler | Tail |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 64.5 | 58.1 | 7.8 | 5.3 | 2.3 | 13.1 |
| Duel | reuse | 6 | 63.7 | 58.6 | 5.3 | 8.1 | 1.8 | 13.1 |
| Duel | both | 6 | 66.1 | 58.2 | 10.3 | 0.8 | 1.9 | 13.7 |
| With bots | base | 5 | 70.3 | 60.4 | 12.1 | 3.1 | 2.1 | 13.5 |
| With bots | reuse | 5 | 67.4 | 56.6 | 10.5 | 0.1 | 1.9 | 14.0 |
| With bots | both | 5 | 77.2 | 57.8 | 18.3 | 8.0 | 2.2 | 15.3 |

### How far the queue extends

To see which shots wait behind the explosion, take every complete nearby fight with four bursts, including those without a corresponding four-burst fight on the other builds. These are **unpaired** results. CPU and runnable are for the first follow-up. Dispatch and handler refer to shot two. The next four columns give median trigger-to-confirmation times in milliseconds. The final column counts on-time confirmations after the fourth round.

| Build | Matches | Fragment hits | CPU | Runnable | Dispatch | Handler | First | Second | Third | Fourth | Rounds 5–12 ≤50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| base | 3 | 269.0 | 206.9 | 54.9 | 152.1 | 1.2 | 52.6 | 204.3 | 115.3 | 36.0 | 24/24 |
| reuse | 3 | 271.0 | 179.9 | 8.9 | 120.7 | 1.4 | 48.8 | 157.4 | 69.8 | 36.5 | 24/24 |
| both | 5 | 278.0 | 191.9 | 22.7 | 168.8 | 1.5 | 59.4 | 205.9 | 118.5 | 35.9 | 40/40 |

**No triplet had four explosions on all three servers.** Two base versus both pairs qualified on their own, with median second confirmation of 224.5 → 187.0 ms. Just one base versus reuse pair qualified, at 204.3 → 157.4 ms. The lower values still miss the target by over 100 ms. There is too little matched evidence to claim either change resolves the stalls.

All 11 four-burst fights missed 50 ms on the second and third shots. All 88 confirmations from rounds five through twelve in those same fights met 50 ms. In the slowest base fight, the opening follow-up lasted 275.0 ms. The serving thread spent 206.9 ms on CPU and waited 67.7 ms to run. The second contact waited 217.3 ms to start, then needed 8.4 ms to enqueue its reply. That shot took 261.1 ms from the trigger. Shots three and four took 177.6 and 88.7 ms as the queue drained. The dispatch wait overlaps the follow-up.

Two-player duels were more encouraging. Both changes together brought median second confirmation from 43.1 to 38.4 ms and p95 across all rounds from 66.2 to 55.0 ms. The second shot itself was quicker in only three of the six pairs. With three bots, that same build delivered a faster second confirmation in one of five matched fights. The median rose from 39.8 to 45.4 ms. These small samples do not justify changing the default combat code.

### Can scheduling alone do it?

For each complete match, add 50 ms to the actual gap between the first two triggers. Subtract the time from the first trigger to the first trajectory submission. That's the most time available to confirm shot two, even with free transport. Compare with the serving thread's CPU time for the two primary impacts plus shot one's follow-up. This deliberately ignores all other costs, including the second fire handler. Each row reports medians over matches, with differences and required cuts calculated individually first. Linux scheduler counters can lag a tick.

| Layout | Build | Matches | Available ms | Serial CPU ms | Over budget | CPU minus available ms | Minimum cut (%) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | base | 6 | 104.5 | 80.9 | 1 | -23.1 | 0.0 |
| Duel | reuse | 6 | 103.7 | 80.7 | 0 | -23.4 | 0.0 |
| Duel | both | 6 | 104.3 | 78.1 | 0 | -26.6 | 0.0 |
| With bots | base | 6 | 104.3 | 78.9 | 1 | -25.8 | 0.0 |
| With bots | reuse | 5 | 105.2 | 75.6 | 0 | -30.0 | 0.0 |
| With bots | both | 6 | 104.4 | 77.5 | 0 | -26.9 | 0.0 |
| Nearby | base | 6 | 104.6 | 177.7 | 6 | 73.3 | 41.2 |
| Nearby | reuse | 6 | 104.8 | 194.6 | 6 | 90.2 | 46.3 |
| Nearby | both | 6 | 104.4 | 215.8 | 6 | 111.6 | 51.7 |

In every nearby fight the CPU work alone exceeded the deadline. The median minimum cut ranged from 41% to 52% across builds. The same calculation leaves headroom in most duels, including with bots. Reducing contention remains useful there.

For the large explosions, the next question is how to reduce work repeated inside each individual strike. In four-burst runs on base, median totals across fragments were 30.8 ms preparing the strike, 38.6 ms searching for contact, 64.2 ms resolving damage and 40.5 ms for the transaction tail. Moving the whole chain to another worker while allowing the next shot to proceed would let it see a body part, rifle or piece of armour that the preceding blast was about to remove. The [current reply boundary](../game/src/strike.rs) already confirms the primary impact before resolving the chain. Any further parallel work must preserve the effect of each committed injury on what happens next.

## Controlled simulation

The [fixed replays](performance-burst-reuse-fixed.csv) start with a prepared body and exclude projectile flight, incoming messages and network delivery. The comparison discards one warm-up per build and repeats each case 18 times. Standing, stepping and turning are primary rifle impacts. Bare and power each apply 60 fragments. The chain, nearby and crossfire cases include the original bullet, grenade fragments and pressure. The fixed cases ran on CPU 0 while the varied cases ran on CPU 1.

Each time column shows a median in milliseconds. Changes are medians of percentage differences against base **within each triplet**. Faster counts strict wins against base. A percentage can therefore differ from the ratio of two displayed medians.

| Case | Base ms | Reuse ms | Both ms | Reuse change | Faster | Both change | Faster |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| standing | 4.07 | 3.99 | 3.99 | +0.2% | 8/18 | -0.2% | 10/18 |
| stepping | 4.79 | 4.66 | 4.74 | -2.2% | 11/18 | 0.0% | 9/18 |
| turning | 7.57 | 7.38 | 7.48 | +1.4% | 9/18 | -1.6% | 10/18 |
| bare | 48.05 | 47.68 | 46.23 | -1.7% | 12/18 | -2.4% | 10/18 |
| power | 62.22 | 59.59 | 61.23 | -4.1% | 13/18 | -0.4% | 10/18 |
| chain | 82.10 | 86.83 | 79.01 | +6.6% | 6/18 | -8.4% | 12/18 |
| nearby | 188.50 | 171.01 | 161.44 | -9.9% | 12/18 | -9.5% | 14/18 |
| crossfire | 326.31 | 309.40 | 326.34 | -5.3% | 12/18 | +3.4% | 8/18 |

### Changing fragment patterns

The [varied comparison](performance-burst-reuse-varied.csv) uses 16 seeds with the nearby fighter and repeats those seeds with moving poses for fragments and resting poses for pressure. Each build's time for a seed and pose is the median over six repetitions. Each of those 32 combinations then counts once. Four restricts the set to four explosions. The raw file includes thread CPU and runnable time.

| Pose | Bursts | Base ms | Reuse ms | Both ms | Reuse change | Faster | Both change | Faster |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| nearby | All | 158.33 | 151.22 | 155.37 | -1.4% | 10/16 | +1.1% | 7/16 |
| nearby | Four | 163.45 | 160.30 | 166.63 | -0.8% | 6/10 | +1.3% | 5/10 |
| moving | All | 158.94 | 160.26 | 157.11 | +0.6% | 7/16 | -3.2% | 10/16 |
| moving | Four | 161.22 | 161.82 | 158.74 | -0.6% | 7/14 | -3.2% | 9/14 |
| both | All | 158.94 | 158.23 | 156.65 | -0.8% | 17/32 | -0.5% | 17/32 |
| both | Four | 162.22 | 160.56 | 160.49 | -0.8% | 13/24 | -1.2% | 14/24 |

Each candidate won just 17 of 32 comparisons. The median paired wall time change was −0.8% for reuse and −0.5% for both. Serving thread CPU moved −0.7% and −0.5% respectively. Adding fracture sharing to reuse was 3.1% slower with stationary poses and 2.4% faster with moving poses. The two directions largely cancel. The 18 repetitions of one nearby pattern gave a much more optimistic result. One fixed seed is a regression fixture, and a poor basis for predicting live gains.

### Inside the strikes

These [extra measurements](performance-burst-reuse-stages.csv) compare base → both over eight alternating pairs per fixed scenario on CPU 1, with [stage timing](../game/src/benchstat.rs) enabled. Each stage sums across fragment strikes before taking the median in milliseconds. Armour is included in setup. Tail includes transaction commit, hooks and cleanup. The full time also includes the original strike and pressure, which are excluded from the fragment columns.

| Case | Setup | Of which armour | Contact | Damage | Tail | Full simulation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| chain | 8.54 → 8.27 | 5.46 → 5.02 | 13.05 → 11.89 | 33.06 → 33.13 | 6.52 → 6.43 | 81.56 → 78.60 |
| nearby | 23.18 → 22.34 | 15.75 → 15.06 | 32.58 → 28.90 | 37.81 → 38.29 | 20.19 → 19.91 | 171.41 → 167.89 |
| crossfire | 34.24 → 35.17 | 21.19 → 22.45 | 51.77 → 49.30 | 130.66 → 134.62 | 34.64 → 34.95 | 307.48 → 309.77 |

The contact search improved in all three layouts. In Nearby the median saving in that stage was 3.7 ms. A full 27.1 ms gap between fixed medians above did not repeat in this separate test. In Crossfire the 2.5 ms contact improvement coincided with more time spent on damage and setup. Medians do not add exactly and this comparison does not isolate why those other stages varied.

## What was worth optimizing

The [compiler comparison](performance-pgo.md) still left a median 208.0 ms for second-shot confirmation with four explosions. The [earlier sample profile](https://github.com/urcades/clash/blob/perf/clash-deflection/docs/performance-deflection.md#what-is-still-expensive) pointed to collision search and transaction work. I checked the stacks again before spending a second core on the first pass over the fragment rays.

Of 3,602 reference samples, 3,017 contained `grenade::fragments_in`. Looking at the innermost such frame, 2,917 were already running the series of strikes and another 69 were in a database read or write. Only 31 samples remained for early geometry and miscellaneous setup outside those regions. Among 303 samples with a grid meeting search in a fragment strike, 156 included `ContactGrid::get`. This is an approximate attribution in a previous build. It suggests that parallelizing initial ray selection would miss most work, and that the later contact search spends considerable time maintaining its inputs.

The [grenade loop](../game/src/grenade.rs) processes fighters in order. One fragment can set off a second belt grenade, break armour, detach tissue, change a fighter's pose or incapacitate them. The next strike must see those changes. This experiment avoids repeated scans while keeping the same depth-first order, every individual Fold3 transaction and the existing simulation rules. It adds no workers.

### Reusing collision grids and placed tissue

The [tissue projection](../game/src/pose.rs) already consumes committed voxel changes under the Fold3 writer. A successful incremental refresh can replace a row at the same address or remove it. It cannot insert or reorder keys. That lets the refresh report two different facts.

- When no cells disappeared, all local addresses are unchanged. A moved pose or a new mark can still use the same grid because bone-local addresses determine the index.
- When neither a row nor the pose changed, the entire projection is unchanged. In that case the [worn armour buffer](../game/src/strike/fragment_armour.rs) already contains the correct tissue prefix. It can skip copying that prefix again.

Armour uses its own subscription. New items, materials, changed voxel addresses or a failed refresh force the existing cold path. Marks and pushed state are still applied. A removal still compacts the armour and refreshes the corresponding grid. An insertion followed by a deletion can produce the same vector length, which is why length alone is insufficient.

The [grid](../game/src/strike.rs) accepts the proof only for the immediately preceding projection. A skipped search breaks that link. Debug builds check the original ordered addresses on every fast path and compare each skipped prefix against the source tissue. Missing data, interrupted strikes and changes during a nested explosion fall back to normal validation. Neither marks nor damage calculations come from the grid.

### Sharing fracture checks

Each living fighter could incur 43 point lookups to determine fracture changes for pain and the same 43 again when logging injuries. Those checks examine 32 ribs, the skull and ten limb segments. The new [break calculation](../game/src/strike.rs) reads the changes once after fracture decisions and shares them in target order. When the strike recomputed a fighter's breaks it still probes the live transaction, including pending changes. Otherwise it walks the existing sparse break rows from the starting snapshot, retaining the same segment limits and ties.

The snapshot case intentionally preserves the old comparison against zero. A miss against an already fractured body can still produce pain and injury records. A killing blow can still record harm even when the dead body no longer receives pain. The check for keeping harm uses the pre-strike death state. Writing the records remains in the original position after fire and knockout processing.

### How much work actually disappeared?

The [debug audit](performance-burst-reuse-counts.csv) covers one fixed replay of each chain, including pressure. It compares the skipped checks with their original inputs. All three replays finished with the same strike order and selected state fingerprints as the release builds. Each placed cell was 28 bytes on this machine.

| Case | Skipped grid comparisons | Addresses skipped | Skipped tissue copies | Cells left in place | Avoided point reads |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chain | 184/244 | 1,202,294 | 91/120 | 400,100 | 9,030 |
| Nearby | 412/568 | 2,148,093 | 215/277 | 645,524 | 4,730 |
| Crossfire | 577/976 | 3,203,120 | 307/481 | 998,582 | 15,695 |

For Nearby the skipped tissue copies represent about 18.1 MB of assignments. The table counts logical cells and probes. It cannot measure cache traffic or bytes read from disk. The point read estimate is 43 × (original sets of lookups − remaining dense sets). Nearby went from 126 sets to 16 dense sets and 48 sparse scans. Those scans still cost time. Each tissue denominator counts successful refreshes only.

### Correctness checks

Across all three builds the recorded strikes, event order and selected final state matched on 16 seeds in each of four scenarios. The comparison covers 1,907 entries for chain, 3,881 for nearby, 6,848 for crossfire and 4,316 for moving poses. The total is 16,952 entries **per build**, including strikes evicted from the short event history. This checks the [replay's recorded fields](../game/examples/perf-chain.rs), without proving every possible game state equivalent.

The focused Rust test run passed 78 tests with six ignored. It included the grenade, blast, gun, fracture, pain and harm tests. New cases exercise stale grid proofs after a skipped strike, equal-length replacements, pose changes, updated armour marks, missing recycled storage, transaction-local breaks, tied leg segments and an old fracture on a miss. All 17 Python performance tool tests on this branch passed. This was a targeted run. Deathmatch, production network latency, browser presentation and the full Rust suite were outside the measurements.

## How to repeat the measurements

The runs used Rust 1.93.1, Python 3.12 and Node 24 on Linux with a four-CPU quota on AMD EPYC 9V74. Use a checkout containing the commits below, with Cargo dependencies already fetched and the three tracked client files present. Run from the repository root. Change CPU numbers as needed. The game builds use the standard locked release profile, including the existing Fold3 revision. Neither the [optional compiler profile](performance-pgo.md) nor any experimental Fold3 patches are enabled.

```bash
set -euo pipefail
work=$(mktemp -d)
for spec in base=5c3b195 reuse=db5f8e3 both=d45b815; do
  name=${spec%=*}
  dest="$work/$name"
  mkdir "$dest"
  git worktree add --detach "$dest/src" "${spec#*=}"
  (cd "$dest/src" && CARGO_TARGET_DIR="$dest/release-build" \
    cargo build --locked --offline --release -p duel --bin duel --lib \
    --example perf-chain --example perf-fragments --example perf-primary --example perf-seed)
  cp "$dest/release-build/release/duel" \
    "$dest/release-build/release/examples"/perf-{primary,fragments,chain,seed} "$dest"
  git worktree remove "$dest/src"
  for case in chain nearby crossfire moving; do
    case "$case" in
      chain) flags=(--sweep);;
      moving) flags=(--nearby --posed-sweep);;
      *) flags=("--$case" --sweep);;
    esac
    CLASH_REPLAY_SESSION=1 "$dest/perf-chain" "${flags[@]}" \
      | grep -E '^(seed=|blow: )' > "$dest/$case.txt"
    test "$(grep -c '^seed=' "$dest/$case.txt")" = 16
    diff -q "$work/base/$case.txt" "$dest/$case.txt"
  done
done

driver=tools/perf/fold-feeds.py
args=("$work"/{base,reuse,both} --builds base reuse both)
taskset -c 1 python3 -B "$driver" varied "${args[@]}" --repeats 6 > "$work/varied.csv" &
pid=$!
taskset -c 0 python3 -B "$driver" fixed "${args[@]}" --repeats 18 > "$work/fixed.csv"
wait "$pid"
for case in chain nearby crossfire; do
  flags=()
  if [ "$case" != chain ]; then flags=("--$case"); fi
  CLASH_STATS=1 CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 taskset -c 1 \
    node tools/perf/fragments.mjs "$work"/{base,both}/perf-chain 8 "${flags[@]}" \
    > "$work/$case-stages.csv"
done
WARMUP_MS=1800 PORT=19862 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
  python3 -B "$driver" live "${args[@]}" --seed "$work/base/perf-seed" \
  --repeats 6 > "$work/live.csv"
python3 -B tools/perf/volley-summary.py "$work/live.csv" --paired --budget --builds base reuse both
```

The [audit patch](../tools/perf/burst-audit.patch) instruments a separate debug checkout. It prints the length and skip flag for each grid request and successful layer refresh, plus the size of a placed cell on the latter. For fractures it prints the number of original consumers and whether the shared check used sparse rows. It also compares every sparse result with the dense query using the same zero baseline. Count only lines between the start and end markers. Keep this build out of timing runs.

```bash
git worktree add --detach "$work/audit" 58aaf75
git -C "$work/audit" apply "$PWD/tools/perf/burst-audit.patch"
(
  cd "$work/audit"
  export CARGO_TARGET_DIR="$work/debug-build" CARGO_INCREMENTAL=0 CARGO_PROFILE_DEV_DEBUG=0
  cargo build --locked --offline -p duel --example perf-chain
  for case in chain nearby crossfire; do
    flags=()
    if [ "$case" != chain ]; then flags=("--$case"); fi
    CLASH_REPLAY_FEEDS=1 CLASH_REPLAY_SESSION=1 \
      "$CARGO_TARGET_DIR/debug/examples/perf-chain" "${flags[@]}" \
      2> "$work/$case-audit.err"
    awk '/^feeds: start/{active=1} /^feeds: end/{active=0}
         active && /^audit /{calls[$2]++; total[$2]+=$3; skips[$2]+=$4; cells[$2]+=$3*$4}
         END{for (k in calls) print k, calls[k], total[k], skips[k], cells[k]}' \
      "$work/$case-audit.err"
  done
)
git -C "$work/audit" apply -R "$PWD/tools/perf/burst-audit.patch"
git worktree remove "$work/audit"
```
