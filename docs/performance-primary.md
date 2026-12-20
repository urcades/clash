# Can we get the first two rifle confirmations under 50 ms?

The [next pass](performance-burst-cpu.md) measures the cost of grenade chains and tests CPU placement on the same server build.

**The existing server stays on the integration branch.** In eight matched close-range Shellshock pairs with two grenades, the reference returned 86/96 confirmations within 50 ms of the trigger. The [spawn-time armour cache experiment](https://github.com/urcades/clash/tree/perf/clash-first-contact) returned 83/96. On those pairs the median first contact improved slightly without bots and got worse with bots. The second contact got worse in both groups. A separate higher-aim control without explosions showed a promising first hit but only one more on-time confirmation in 48 shots. That is weak support for adding a worker and another database subscription per running guns match.

**The first and second shots have different problems.** At 28.3 m and 850 m/s, flight leaves about 16 ms for processing and delivery. The opening hit can exceed that on CPU alone. Then the same connection handles any grenades it triggered before it can dispatch the next shot. On the reference server, the second handler itself took a median 1.5 ms with no bots. It spent another 12.5 ms queued. On the experimental server those medians were 1.7 and 20.0 ms. The larger explosion chains can take the session out of action for over 100 ms.

**The integration branch keeps the client changes.** Computing [surface lighting](#preserving-voxel-lighting-during-damage) from five-cell rows cut median full body rebuild time by 22–25% in the paired tests. [Blood collision culling](#a-client-change-worth-keeping) cut the crowded fixture from 1.64 to 1.06 ms per frame. These savings do not establish a server latency gain. Tail latency is still high on the client and in the [release check](#fresh-release-check-and-a-different-stall). Neither optimization changes gameplay, the server's injury model or projectile flight.

## Live comparison

The [40 attempts](performance-primary-final.csv) compare the previous release on the left to the experimental server on the right. Times are milliseconds on Linux loopback. Contact starts after flight when the client submits the trajectory. Confirmation starts at the trigger. Both end when the client gets the authoritative reply. Belt rows match paired volleys with exactly two 60-hit bursts following the first shot. The chest row matches pairs with no fragments. The last table retains every complete volley even if the explosions differed. An acknowledgment of the trigger, a confirmed hit after flight and an update on a rendered frame are three different events. These tests measure the first two.

### Same fragment count on both builds

| Trial | Pairs | First contact | First from trigger | First ≤50 ms from trigger | Second contact | Second from trigger | Second ≤50 ms from trigger |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 5 | 31.8 → 30.1 | 66.2 → 64.5 | 0/5 → 1/5 | 14.0 → 21.7 | 49.0 → 55.8 | 3/5 → 2/5 |
| 28.3 m, 3 bots, belt | 3 | 13.3 → 25.2 | 46.9 → 59.6 | 2/3 → 0/3 | 5.7 → 24.3 | 40.3 → 58.0 | 2/3 → 0/3 |
| 28.3 m, 0 bots, chest | 4 | 22.6 → 12.1 | 57.5 → 47.1 | 1/4 → 2/4 | 6.5 → 10.8 | 41.5 → 45.9 | 4/4 → 3/4 |
| 102.5 m, 3 bots, belt | 1 | 17.8 → 13.2 | 138.8 → 134.7 | 0/1 → 0/1 | 26.4 → 16.3 | 147.8 → 137.7 | 0/1 → 0/1 |

### What occupied the handler in those pairs

| Trial | First CPU | First runnable wait | Pieces reused¹ | Placement¹ | Follow-up | Follow-up CPU | Second dispatch wait | Second handler |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 25.8 → 23.2 | 3.1 → 5.3 | 16.0/16.0 | 7.9 | 75.5 → 81.4 | 68.6 → 72.3 | 12.5 → 20.0 | 1.5 → 1.7 |
| 28.3 m, 3 bots, belt | 10.9 → 19.4 | 1.8 → 5.9 | 16.0/16.0 | 5.4 | 77.9 → 87.6 | 67.1 → 69.0 | 3.5 → 22.6 | 3.0 → 1.5 |
| 28.3 m, 0 bots, chest | 19.7 → 10.6 | 1.0 → 0.9 | 16.0/16.0 | 5.1 | 0.0 → 0.0 | 0.0 → 0.0 | 0.1 → 0.1 | 5.6 → 10.1 |
| 102.5 m, 3 bots, belt | 15.3 → 11.4 | 1.7 → 0.0 | 16.0/16.0 | 0.9 | 96.0 → 91.4 | 78.4 → 77.9 | 21.8 → 13.9 | 1.5 → 2.1 |

¹ Only the experimental build has the two armour counters. Times are medians by column. CPU time is on the session thread and can overlap other server work.

### Every complete volley, including different explosion chains

| Trial | Complete / attempts | Fire ack p95 | Contact p95 | Contacts ≤50 ms | From trigger p95 | Within 50 ms of trigger |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 0 bots, belt | 5/5 → 5/5 | 46.9 → 44.0 | 31.8 → 36.3 | 59/60 → 59/60 | 66.2 → 71.1 | 52/60 → 53/60 |
| 28.3 m, 3 bots, belt | 4/7 → 6/7 | 40.2 → 56.3 | 38.3 → 36.8 | 47/48 → 71/72 | 83.9 → 71.9 | 44/48 → 62/72 |
| 28.3 m, 0 bots, chest | 4/4 → 4/4 | 2.6 → 2.3 | 26.4 → 18.6 | 48/48 → 48/48 | 61.4 → 54.0 | 43/48 → 44/48 |
| 102.5 m, 3 bots, belt | 4/4 → 3/4 | 3.3 → 45.8 | 26.4 → 21.2 | 48/48 → 35/36 | 147.8 → 142.8 | 0/48 → 0/36 |

### Where to look in the raw data

- The first two confirmations accounted for 9/10 missed deadlines on the reference and all 13 misses on the experiment in the eight matched close-range grenade pairs. The next ten shots per volley met the target 79/80 and 80/80 times respectively. The difference between contact and full confirmation is substantial. Both builds returned 95/96 contacts within 50 ms of the client sending the path.
- The experimental cache supplied all 16 pieces on the first shot in 16/18 complete volleys. The two other trials reused 14 and 15 pieces. Even with 16 pieces reused, the placement call ranged from 0.88 to 10.59 ms. Database row decoding alone cannot explain those stalls. This comparison also changes shared strike code, so it cannot isolate the cost of the new subscription.
- Across all 35 complete volleys, **all five contacts over 50 ms were second shots**. Each spent over 94% of its contact time waiting for dispatch. The worst experimental trial had 169 fragment strikes. The first handler spent 200.6 ms on follow-up, including 159.6 ms of CPU, then the second shot spent 132.1 of 133.8 ms waiting. The worst reference trial had 144 strikes and a 94.2 ms second contact. Fragment totals can include other fights. Consult the first handler time before attributing the delay to one player's explosion.
- Four close bot trials lacked a usable rifle at the start. One long-range bot trial had rejected actions including a flinch. Only one long-range pair had the same two-burst workload on both sides. The comparison at that distance is descriptive. No complete window recorded cgroup CPU throttling.

## Fresh release check and a different stall

I built the integration branch with the previous server logic and the two client changes. The release binary contains both updated scripts and the reference WebAssembly. Cargo checked the server and examples, all 190 selected client tests passed and the three isolated rifle hits again matched the reference. The WebSocket harness never runs the browser scripts. The [release check](performance-primary-release.csv) is a functional check and a useful measure of run-to-run variability. It cannot measure the client improvements.

The first pair completed all shots on both sides. On the integrated build, the third handler suddenly took 328.7 ms after 9.2 ms waiting for dispatch. Its thread recorded 142.7 ms of CPU and 183.5 ms runnable but waiting. The fourth contact spent 314.1 ms waiting for dispatch and arrived after 370.1 ms, or 425.9 ms from its trigger. Even the client showed a 187.5 ms trigger interval against a requested 90 ms. There were no bots or recorded cgroup quota stalls. These counters do not identify the underlying cause. The long wait inside the third handler differs from the five second-shot delays in the cache comparison.

I repeated four pairs after observing the stall. All ten volleys completed with two 60-hit bursts. These use the first short-range command below with the integration binary in the second position, first with one pair and then with four pairs. The CSV numbers pairs consecutively across the two runs.

| At 28.3 m without bots | Contacts ≤50 ms | Contact p95 | Confirmations ≤50 ms | Confirmation p95 |
| --- | ---: | ---: | ---: | ---: |
| All five pairs | 58/60 → 55/60 | 40.7 → 91.8 | 51/60 → 48/60 | 75.7 → 147.7 |
| Four repeat pairs only | 47/48 → 47/48 | 30.4 → 32.4 | 41/48 → 41/48 | 64.8 → 71.1 |

The repeats still saw a 71.1 ms ninth contact on the reference and a 90.0 ms twelfth contact on the integrated build. Runnable waits were 47.3 and 60.1 ms respectively. High-percentile results depend heavily on host conditions and a small number of stalls. Repeat on a controlled host with per-thread scheduling counters before drawing conclusions about production.

## Next server target

1. Start with the existing [fragment replay](../game/examples/perf-chain.rs). At 90 ms cadence, a 32 ms first contact, 1.5 ms second handler and 34 ms of flight leave approximately 72 ms for the first follow-up to keep the next confirmation under 50 ms. The follow-up starts after the first reply and overlaps the next flight. At the current workload it regularly outlasts that allowance. Record time per target and per fragment for body connectivity, harm and equipment writes, and Fold3 publication. The slowest 144–169-hit trials matter more here than another small reduction on already fast later shots.
2. Separate cold startup from first damage. In the same server process compare the first suit, a second untouched suit and a respawn. Record thread CPU, page faults, allocations, exclusive writer wait and the time to flush derived changes. The current harness starts a fresh process for every volley. It cannot identify which costs recur in long sessions.
3. Preserve event order. A grenade can incapacitate the shooter or move equipment before the next round. Test cheaper processing of the queued effects against the same replay fingerprints. Letting later actions overtake those effects can change the outcome of the fight.
4. Measure trigger, flight, acceptance, authoritative contact and first displayed effect by round in an instrumented browser. Repeat under a production CPU limit, with moving opponents and real network delay. The 50 ms close-range goal remains open. The graphics changes apply to both modes, but this round of live tests exercised Shellshock only.

## Preserving voxel lighting during damage

A full rebuild of a detailed body took 107.5 ms in the client test suite, above the 80 ms assertion. [The optimized surface pass](https://github.com/urcades/clash/commit/17c6cc3) reads each five-cell row of the neighbourhood once. A 32-entry table gives the solid count and horizontal contribution to the surface normal. The rows also serve the ambient occlusion calculation. Lighting masks are shared for identical directions within one rebuild. Their keys encode all three signed integer sums exactly. The outward test still uses the normalized floating-point direction, since a grazing sample can change sides with integer arithmetic.

The [comparison](performance-primary-surface.csv) uses the actual clone fixture, rig, skin weights, skin tones and changes to the marks on eight skin cells of the torso. Both clients have separate bodies for plain rebuilds, new memos and edits with a reused memo. The benchmark checks that the edit path keeps its memo and that every output matches, including positions, colors, normals, occlusion, bone weights and the voxel-to-instance map. A [direct neighbourhood test](../game/client/test/voxels.test.mjs) also checks negative coordinates, zero normals, joint caps and grazing angles. The existing memo tests ran against the original client for cuts, bruises, burns, scars, severing and equipment changes.

The table pools the 25, 49 and 151 pairs in the initial, repeat and long runs. Five warm-up pairs precede each alternating run. The edit test does not remove tissue. A fresh memo uses an already loaded body. The Node wall times include CPU-side creation of draw data and any scheduling delays or garbage collection, excluding fixture preparation, output comparisons, drawing and network delay. The table uses the unchanged reference on the left and the integrated client on the right.

| Rebuild | Median ms | Change | p95 ms | Within 50 ms | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Full rebuild, no memo | 12.51 → 9.43 | -24.7% | 33.66 → 33.82 | 220/225 → 223/225 | 189/225 |
| Full rebuild, new memo | 13.07 → 10.21 | -21.9% | 29.72 → 39.29 | 223/225 → 216/225 | 185/225 |
| Eight skin edits, reused memo | 3.30 → 3.06 | -7.4% | 13.97 → 15.39 | 225/225 → 223/225 | 163/225 |

The medians improved, but **slow frames remain a problem**. Creating a new memo missed 50 ms nine times on the integrated version, up from two. Its largest sample was 405.8 ms, paired with a 105.2 ms reference sample. The paired timings share a JavaScript heap and can include garbage collection for either build.

To check that effect I also ran [eight alternating pairs of fresh Node processes](performance-primary-isolated.csv). Each process timed one implementation, with five warm-up iterations followed by 25 measurements per case. The new version improved median times for full builds in seven of eight pairs. For small edits it won only two of eight. The pooled edit medians were essentially identical. The impact on the slowest frames remains inconclusive.

| Separate processes | Median ms | p95 ms | Within 50 ms |
| --- | ---: | ---: | ---: |
| Full rebuild, no memo | 14.65 → 10.97 | 36.91 → 34.43 | 197/200 → 196/200 |
| Full rebuild, new memo | 16.14 → 12.70 | 43.99 → 37.64 | 195/200 → 195/200 |
| Eight skin edits, reused memo | 3.76 → 3.75 | 16.90 → 17.21 | 199/200 → 198/200 |

The archive also retains a separate attempt to keep the direction cache across rebuilds. In the `retained` comparison the left side is the local cache and the right side is the persistent cache. The latter was 6.3% faster at the median without a memo, 2.6% faster with a fresh memo and 3.4% slower for edits. Edits were faster in only 15/49 pairs. The `retained-vs-base` rows compare that experiment to the original client. The integrated version releases its lookup table with the rebuild.

Reproduce the integrated comparison from the branch containing this report.

```bash
old_voxels=$(mktemp)
git show 6919624:game/client/voxels.js > "$old_voxels"
taskset -c 0 node tools/perf/voxel-surface.mjs "$old_voxels" 151
# For independent heaps repeat these two commands eight times, reversing order each time.
taskset -c 0 node tools/perf/voxel-surface.mjs "$old_voxels" 25 --single
taskset -c 0 node tools/perf/voxel-surface.mjs game/client/voxels.js 25 --single
OLD_VOXELS="$old_voxels" node --test --test-concurrency=1 \
  game/client/test/{ammo,net,gun,gunner,hits,hits-predict,blood,blood-world,clone-armour,voxel-wire,voxels,mesh-memo,shade,skin-look,worn-weapon}.test.mjs
```

## A client change worth keeping

**[Blood collision culling](https://github.com/urcades/clash/commit/2e711ea) saved 0.58 ms per simulated frame in a crowded scene.** Drops used to check every body's sphere. With eight or more bodies the client now builds an index of one-metre columns on demand. It expands the columns by the collision radius and the maximum short step. Longer steps still check every body. Individual voxel grids also skip empty height bands. Hit order, ties, moving anatomy, the water surface and the floor retain their original rules. This affects the cost of drawing a fight on the client. The server still determines blood loss and death.

| [Seven alternating pairs](performance-primary-blood.csv) | Reference median | New median | New faster |
| --- | ---: | ---: | ---: |
| 20 resting bodies | 1.642 ms | 1.064 ms | 7/7 |
| No resting bodies | 0.094 ms | 0.097 ms | 2/7 |

These are Node timings of the existing blood fixture on CPU 0, excluding rendering. Each sample uses the best of three runs, averaging the last 120 of 240 frames. One warm-up pair is excluded. The workload includes more bleeding sources in the crowded scene. The original test failed once during compilation, passed separately on an idle CPU and passed 6/7 timed trials. The new code passed 7/7. The threshold remains `twenty < 1 + 8 * none`. To reproduce the raw timing, log `none` and `twenty` immediately before this assertion in a local copy of the test in both checkouts, and run the named test below. The comparison uses the same original fixture against each version of `blood.js` with the same WebAssembly.

```bash
taskset -c 0 node --test --test-name-pattern='blood with 20' game/client/test/blood.test.mjs
```

## Does reserving memory early help?

I ran a [separate five-pair probe](performance-primary-heap.csv) on the **reference server logic**. Both sides link the same unmodified release library, with a small wrapper around the WebSocket handler. For each connection the experimental path writes 64 blocks of 64 KiB, releases 63 before entering the session and holds the last block until disconnect. This gives the allocator a chance to reuse resident memory. The 4 MiB of writes cost 1.3 to 4.8 ms per session before gameplay. The test did not measure actual page residency.

For the 28.3 m two-grenade scenario without bots, median first contact went from 32.2 to 30.4 ms. Second contact went from 28.1 to 29.8 ms. On-time close confirmations went from 52/60 to 50/60. This offers no reliable case for allocating extra memory when a player joins. I left this probe out of the runtime.

To repeat it, insert this wrapper just before `kit::serve` in a disposable reference checkout. Build once and compare the same binary with `CLASH_TEST_SCRATCH` absent and present. The second path can be a launcher that exports the variable and uses `exec` to run the binary. Use the first short-range command below with those two paths.

```rust
    let prime = std::env::var_os("CLASH_TEST_SCRATCH").is_some();
    let sockets: Box<kit::Sockets> = Box::new(move |tcp, req, headers| {
        let guard = (prime && req.path == "/ws").then(|| {
            let start = std::time::Instant::now();
            let mut warm = Vec::with_capacity(64);
            for _ in 0..64 {
                warm.push(std::hint::black_box(vec![1_u8; 65536]));
            }
            let anchor = warm.pop();
            drop(warm);
            eprintln!("scratch us={}", start.elapsed().as_micros());
            anchor
        });
        let result = sockets(tcp, req, headers);
        drop(guard);
        result
    });
```

## Replay checks

The [75 timed pairs](performance-primary-replays.csv) exercise first contact without an active match or a spawn cache. Standing, stepping and turning use fresh power armour, a single rifle hit and no explosives. They strike a waist plate, a chest plate and a helmet respectively. In every pair the shots broke 13, 17 and 23 armour cells respectively and matched the reference strike order and final state fingerprints. The other four cases exercise the shared strike code. Each replay includes all secondary damage, excluding setup and verification.

| Case | Reference median | Experiment median | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: |
| standing | 4.29 | 4.54 | +5.8% | 6/11 |
| stepping | 4.93 | 4.99 | +1.3% | 5/11 |
| turning | 7.77 | 7.83 | +0.8% | 5/11 |
| chain | 101.20 | 102.83 | +1.6% | 4/11 |
| bare | 58.14 | 56.32 | -3.1% | 8/11 |
| power | 73.63 | 71.77 | -2.5% | 6/11 |
| crossfire | 407.71 | 384.89 | -5.6% | 3/9 |

There is no consistent gain on the single hits. The four-grenade crossfire has a better median but loses six of nine pairs. Treat that as inconclusive.

The separate Ring and Yard sweeps matched the reference on **32 seeds** for order, final state and all 8,755 blow log lines. These checks cover physical injury, inventory, armour and terrain outcomes in those cases. The initial experiment passed 235 selected Rust tests with ten ignored. After bounding cache invalidation and reusing per-piece thickness, 80 focused Rust tests passed with seven ignored, including cache invalidation, rejected writes, changed suits and the direct fallback. The groups overlap. Replays compare sampled paths and do not establish all possible match outcomes.

## What the experimental server does

- Shellshock prepares the shape of each fighter's armour at spawn. One worker per running guns match reads compact cells in bone coordinates. The strike still looks up ownership, material properties, current pose and tuning. It rebuilds world positions from the clamped pose. There is no change to authoritative hits, injury rules, weapon timing or the wire protocol.
- The worker subscribes to Fold3 item edits before taking a snapshot. A change to any cell evicts its whole piece. A newer commit already consumed while building a suit prevents installing that older snapshot. The shot checks the database identity and drains pending changes inside the writer. It falls back to a direct database read if the worker holds the lock, the drain reaches eight commits or an entry is missing. The limit counts commits. One large commit can still be costly.
- The pending spawn queue holds at most six requests. Each fighter can contribute at most 32,768 cached cells. The worker drains changes even during quiet periods. This trades some background CPU and memory for less work during the shot. Total server CPU in the CSV covers the measurement window and excludes initial warm-up.
- On a cold hit, the server uses a streaming snapshot under the single writer. This reads the same committed state as `tx.read()` while avoiding intermediate vectors of tissue and armour rows. Consecutive uncached piece IDs share a cursor. ID gaps and prepared pieces break the scan.
- Ceramic damage searches the struck piece in item order. The tissue writer emits separate runs for removals and insertions before the existing stable sort. This keeps the order of multiple edits to one voxel intact. The shared strike changes also apply outside Shellshock. Melee latency was not measured.

## Reading the measurements

The [previous comparison](performance-fragment.md) identified a recurring delay on the first two shots. This pass uses a fresh reference run on the same host. A trigger acknowledgment only means the server accepted the trigger. Contact starts when a scripted client sends its path after projectile flight. Confirmation starts at the trigger and ends when that same authoritative contact reply arrives. At 850 m/s, the 28.3 m test uses about 34 ms for flight alone. At 102.5 m it uses about 121 ms, so the 50 ms goal at that distance can apply only to contact processing and delivery.

The live harness runs a fresh Yard server on CPUs 0 and 1, with two clients on CPU 3. It uses the same seed executable on both sides, clear weather, fixed spawns, 1.8 s warm-up and twelve rifle rounds at a requested 90 ms interval. The first aim height is 1,040 mm near the belt at short range, 1,050 mm at long range, or 1,450 mm for the higher aim control. Aim rises 15 mm each round. The order of the two server builds alternates by pair.

A complete volley has both starting poses, 12 fire and contact replies, all 12 corresponding handler records, an observed target change and no reported errors. Matching additionally requires both sides of the same pair and scenario to produce the specified workload. Two bursts means exactly 120 completed fragment strikes in two 60-hit bursts between the first and second rifle blows, with no other fragments. Zero bursts means no fragment strikes. Bot actions, seeds, scheduling and damage can still differ. Measurements within each volley are correlated.

Times are in milliseconds. Each comparison shows reference → candidate. Per-shot summaries use medians, and pooled p95 uses nearest rank. Raw times are used for the 50 ms counts. `shot1_place_us` measures the armour placement call, including cache validation, after inventory discovery. It excludes scanning the target's tissue. Reference rows lack this counter. No build or test ran during the timed comparisons. These are local WebSocket measurements, with no WAN or browser frame delay.

## Reproduce

Use Linux with Rust 1.93.1, Node 24.24.0 and the same client WebAssembly. Reference [6919624](https://github.com/urcades/clash/commit/6919624) and candidate [e0b09c9](https://github.com/urcades/clash/commit/e0b09c9) use the same Fold3 revision. The new benchmark was linked directly against the unmodified reference release library with rustc at opt-level 3. The commands below instead build the identical example source in each checkout with Cargo. Use the current branch's measurement scripts on both sides.

Set `BASE` to a disposable checkout of 6919624 and `NEW_TREE` to a separate checkout of [perf/clash-first-contact](https://github.com/urcades/clash/tree/perf/clash-first-contact). Run the commands from the integration branch containing this report. The experimental Rust cache is deliberately absent from that integration branch. Adjust the CPU IDs and port for the host.

```bash
cp "$NEW_TREE/game/examples/perf-primary.rs" "$BASE/game/examples/perf-primary.rs"
for tree in "$BASE" "$NEW_TREE"; do
  (cd "$tree" && cargo build --locked --release -p duel --bin duel \
    --example perf-primary --example perf-seed --example perf-chain --example perf-fragments)
done
old="$BASE/target/release"
new="$NEW_TREE/target/release"
compare() {
  local example=$1
  shift
  taskset -c 0 node tools/perf/fragments.mjs \
    "$old/examples/$example" "$new/examples/$example" "$@"
}
compare perf-primary 11
compare perf-chain 11
compare perf-fragments 11
compare perf-chain 9 --crossfire

volley() {
  WARMUP_MS=1800 PORT=19838 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$old/duel" "$new/duel" \
    "$new/examples/perf-seed" --cadence-ms 90 "$@"
}
volley --pairs 5 --case 2,0,1040 --close > near.csv
volley --pairs 7 --case 2,3,1040 --close > battle.csv
volley --pairs 4 --case 2,0,1450 --close > chest.csv
volley --pairs 4 --case 2,3,1050 > rapid.csv
python3 tools/perf/volley-summary.py --paired docs/performance-primary-final.csv
python3 tools/perf/volley-summary.py docs/performance-primary-final.csv
```

Each summary command also takes a single scenario CSV. The raw match data retains failures. The archived comparisons use the fixed-seat fixture from the previous pass. Each run creates temporary saves outside the repository.
