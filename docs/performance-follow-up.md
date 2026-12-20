# Clash performance fixes

**Follow-up** — The next pass covers [grenade chains, Fold3 writes and grid persistence](performance-contention.md). The measurements on this page describe the branch through [c3ee6d8](https://github.com/urcades/clash/commit/c3ee6d8).

The comparison point is [bb21a10](https://github.com/urcades/clash/commit/bb21a10adbe17dbad34d4476b450158ef750b67b). The complete set lives on [perf/clash-frame-time](https://github.com/urcades/clash/tree/perf/clash-frame-time). Use that branch to test the changes together. Nothing in this pass changes the save schema, the hit model, the simulation rate or the available maps.

**Biggest wins in local tests.** On the shots that set off grenade chains, the first authoritative contact reply fell from 710–1,455 ms to 34–47 ms. The largest subsequent contact still took 566 ms in those trials. In clear non-explosive matches with zero bot fighters, skipping the unused helper brought median server CPU from 95.9% to 6.9% of one core. The three-bot runs below show why that saving cannot be extrapolated to a populated arena.

## What changed

| Area | Mechanism | Review |
|---|---|---|
| Projectile confirmation | Enqueue the original shot result after Fold3 accepts the primary strike. Preserve the order of secondary explosions. Look up grenade contacts only on relevant body parts in sorted pose data. | [Combat](https://github.com/urcades/clash/commit/580e10d) and [timing](https://github.com/urcades/clash/commit/2dce969) |
| Combat transactions | Read sparse overrides once in a transaction and reuse one tuning snapshot for damage calculations. The next transaction observes subsequent edits. | [Tuning](https://github.com/urcades/clash/tree/perf/clash-tuning) |
| Broadcasts | Share immutable frame buffers across recipients. Defer compression until a recipient needs it. Keep FIFO delivery. | [WebSockets](https://github.com/urcades/clash/tree/perf/clash-broadcast) |
| Navigation | Skip graphs for human multiplayer pages. Start helpers for assigned bots, keep retiring fighters assigned, cancel obsolete builds and batch dirty graph work before decisions. Recognize Crypt's glowing wax material. | [Bots](https://github.com/urcades/clash/tree/perf/clash-navigation) |
| Snow and water | Rasterize column tops for snow without building every water span. Cosmetic wear still wakes liquids. Read buffers and pending mesh updates have separate queues. | [Weather](https://github.com/urcades/clash/tree/perf/clash-weather) |
| Spill terrain | Pack overlapping floors into contiguous spans. Defer a neighboring chunk until a liquid stack can reach that edge. | [Server grid](https://github.com/urcades/clash/tree/perf/clash-grid) |
| Destruction | Use nearby blocks to update sky heights, upload changed rectangles and compare only touched rows on native helpers. Retain a full upload fallback for skipped versions. | [Local updates](https://github.com/urcades/clash/tree/perf/clash-locality) |
| Join | Use the successful join's same-origin, versioned map hint to start a fetch during startup. Only the ordered socket frame selects a plan. Cache each worker under a hash of its own source. | [Startup](https://github.com/urcades/clash/commit/b9bb7ea) and [join tests](https://github.com/urcades/clash/commit/2ce12f7) |
| Large maps | Split Tower meshes into cubes in the worker. Limit initial and subsequent upload batches. Reuse a growing WebGL index buffer for standard quads and keep explicit custom topology. | [Loading](https://github.com/urcades/clash/tree/perf/clash-loading) |
| Visibility | Cull static casters against each light's own view, limit fog work and fix the threshold for switching back to fine detail. Offscreen objects can still cast shadows. | [Graphics](https://github.com/urcades/clash/tree/perf/clash-graphics) |

The worker protocol and the page URL change should ship together. The coarse-mesh change is based on the integration branch. To take only that follow-up, review commit 8a9c752 after the graphics and loading changes.

## Server measurements

The most important distinction is between the primary result and the next input. The server can confirm the strike that set off a grenade as soon as its transaction commits. Secondary fragments still run in order on that session. No hit is predicted as successful and no fragment budget was cut.

### Alternating release runs

All times in this table are milliseconds. Each row has three trials of 12 rounds. Bursts and first-contact replies appear in trial order. The p95 is the nearest rank over all 36 contact replies in the row. CPU is the median of three process averages.

| Roster and starting height | Bursts | First replies | Median | p95 | Max | CPU |
|---|---|---|---:|---:|---:|---:|
| 0 bots, 1.36 m, main | 0, 0, 0 | 51, 57, 94 | 19.4 | 94.1 | 115.6 | 95.9% |
| 0 bots, 1.36 m, branch | 0, 0, 0 | 32, 54, 30 | 11.3 | 54.2 | 60.4 | 6.9% |
| 0 bots, 1.05 m, main | 1, 2, 2 | 710, 1246, 1455 | 581.8 | 1364.0 | 1455.4 | 99.8% |
| 0 bots, 1.05 m, branch | 1, 2, 2 | 34, 44, 47 | 10.0 | 514.9 | 566.1 | 17.1% |
| 3 bots, 1.36 m, main | 0, 0, 0 | 54, 61, 68 | 22.1 | 143.4 | 157.4 | 60.2% |
| 3 bots, 1.36 m, branch | 0, 0, 0 | 99, 75, 80 | 23.1 | 742.5 | 846.3 | 58.9% |
| 3 bots, repeat, main | 0, 0, 0 | 194, 59, 65 | 21.1 | 68.6 | 194.1 | 64.3% |
| 3 bots, repeat, branch | 0, 0, 0 | 57, 61, 70 | 19.6 | 69.5 | 94.6 | 54.6% |

The [per-round measurements](performance-shellshock.csv) include every shot and trigger reply, per-run CPU, logged explosions and unusually slow grid ticks. A blank slow-tick field means no log over the 250 ms reporting threshold. Keep the early and alternating runs separate because load and builds differed. The alternating runs used a fresh store for each trial, one server core, a separate client core and no concurrent builds. The zero-bot trials started with main, then the branch, then main in each height group. The three-bot trials started with the branch, then main, then the branch. After the long stall we repeated those pairs in the opposite order, again at 1.36 m.

**Three-bot tail latency remains a release risk.** In the initial comparison, median contact time with active bots was essentially flat (22.1 vs 23.1 ms). Branch p95 was worse (742.5 vs 143.4 ms). Three contacts in the first branch run waited 846, 742 and 604 ms. That server logged an 832 ms grid tick, with 3 ms in simulation and 828 ms in the interval covering melt, flame publication and saving. No grenade went off. This is a different timing signature from the 604 ms step below. The other two branch runs peaked at 107 and 149 ms.

The three additional pairs gave p95 values of 68.6 ms on main and 69.5 ms on the branch. Pooling all six trials per build (72 contacts each), median contact latency was 21.6 vs 22.4 ms, p95 was 117.6 vs 149.3 ms and the worst contact was 194.1 vs 846.3 ms. Bot behavior and scheduling vary across trials. Keep this as a branch for playtesting until the large stalls can be isolated.

### What the earlier run caught

The first six runs per build used the same inputs before the server grid and final Tower changes. These included concurrent compilation on the machine. On main, the two trials with grenades returned the first hit at 658 and 1,067 ms. On the early branch, the three explosive trials took 22, 130 and 33 ms. One later contact still took 864 ms. The corresponding grenade took 950 ms including blast time. Different trials triggered different numbers of explosions.

One non-explosive trial on that branch reached 678 ms for a contact while a 626 ms grid tick was logged. The timing includes scheduling delays. It cannot establish whether the grid caused the stall. A spill can make the server prepare 10,000 terrain columns per chunk. [The server grid change](https://github.com/urcades/clash/commit/3a399f0) counts spans first, fills one contiguous buffer in block order and prepares neighboring floors only across reachable edges. In an isolated optimized Rust packing probe, all 10,000 columns matched. Median packing time over 21 repeats went from 774 to 22 µs for one layer and from 1,344 to 135 µs for eight. This measures one component of a cold step.

A synthetic WebSocket probe on a compressible 64 KiB payload measured preparation, queueing and draining, with no socket writer or network. The median for one plain recipient dropped from 253 to 1.3 µs. Six sends of a cached plain frame dropped from 8.6 to 0.32 µs. Six sends with compression enabled were similar at 273 and 263 µs.

### How to read the figures

The Linux probe runs two stationary WebSocket clients in a fresh Yard Shellshock store set to clear weather at noon. Runs use a 5.5 s observation window with no bots and 12 s with three bots. They send poses every 33 ms. The shooter submits 12 synthetic rifle paths about 110 ms apart after a 3.8 s warmup. The aim rises 15 mm per round. The first contact timer starts when the client sends the path after the simulated flight and ends when it receives the matching shot reply. The fired timer starts with the trigger command. Neither includes browser rendering. The CPU percentage is process CPU time divided by elapsed time, with one full core equal to 100%.

Aim alone cannot guarantee a grenade detonation. Use the server's fragment logs to label explosive trials. The number of fragments and spawn positions can vary. These are short local samples. They establish what the server waited for and do not predict production percentiles.

The new replied statistic measures time from shot dispatch to a successful queue insertion. The existing judged statistic includes synchronous secondary work. The reply does not promise that fragments, bleeding, death or remote presentation have completed. A later input from the same socket can still wait for fragmentation. Moving damage to another thread without a defined ordering policy risks changing which player dies first.

## Client measurements

### Geometry and lighting

The Tower worker produced all 1,491,051 fine quads in 5,479 pieces. A mocked upload of the complete backlog took 62 batches. The largest batches by each measure were 59,822 faces and 96 pieces. A single oversize mesh is admitted to guarantee progress. Startup waits for geometry if collision finishes first. Nearby pieces arrive first, so some of the scene can still fill in after the first frame.

The standard fine index buffers would occupy 35,785,224 bytes in aggregate. The growable shared buffer reached 1,572,864 bytes, a 32.6 MiB estimated saving. A separate WebGL2 SwiftShader test alternated shared and explicit indices across buffer growth with identical pixels. GPU driver allocation and frame times on gaming hardware remain unmeasured.

At 1080p a stationary Tower spawn view previously toggled 112 pieces between levels each warm frame. After correcting the switch thresholds it toggled zero over six warm frames. [The follow-up](https://github.com/urcades/clash/commit/8a9c752) draws the repeated part of a coarse mesh once per visible box, cell size and edit generation. It retains each piece's ground faces. Compared with the stabilized selector before this last change, the 1080p warm view went from 1,284,384 to 1,067,994 triangles and from 987 to 777 submissions. Coarse meshes can still be built more than once.

| Static geometry submitted | Sun cascades before | Sun after | All brazier faces before | Braziers after |
|---|---:|---:|---:|---:|
| Hall | 785,788 | 421,973 | 4,584,024 | 1,517,000 |
| Yard | 542,308 | 207,206 | 6,567,132 | 3,270,736 |
| Crypt | 1,129,892 | 539,623 | 3,190,140 | 1,440,732 |

These are CPU-side counts with stubbed GPU submission. The sun values are spawn averages. Braziers refresh on a schedule, so the full set of faces is a workload comparison across refreshes.

### Weather and block edits

The seeded snow probe exercises the page-side remote grid, wind and debris at spawn. It excludes the worker, GPU and network. On Yard, the median over three pairs for the first snow-covered frame fell from 1,088 to 71 ms. The next ten frames after a cosmetic chip together fell from 446 to 0.93 ms. The warm 60-frame totals varied, with medians of 12.9 and 14.6 ms. The remaining first-use stalls are still greater than a 16.7 ms frame budget. The chip preserves wake-ups, so liquid movement can resume.

On single cold runs on Hall and Crypt the first snow frame went from 245 to 39 ms and from 407 to 64 ms respectively. All 6,666 sampled snow results across the three maps matched byte for byte.

A separate deterministic worker probe with 48 dirty liquid chunks reduced read-buffer transfers from 13,440,000 to 6,720,000 bytes. Genuine geometry changes can still cause full weather cache rebuilds. Across 595 sampled block edits the sky heights and versions matched the baseline. For 14 local Tower edits, median CPU time for the height update fell from 9.67 to 0.10 ms. This excludes GPU work.

## Reproduce

Use the workspace root with Rust, Linux, curl and Node 24. Each server probe uses a fresh store in a temporary directory. The three-bot command reproduces one run. Repeat it six times on each revision for both sets of trials. The harness builds a release binary, prints its temporary store directory, stops its own process on exit and leaves the logs there. Pick two available cores or omit the CPU variables. Run timings separately from builds and long test suites.

```sh
for height in 1050 1360; do
  for trial in 1 2 3; do
    HEIGHT_MM=$height SERVER_CPU=0 CLIENT_CPU=3 bash tools/perf/shellshock.sh
  done
done
BOTS=3 HEIGHT_MM=1360 WINDOW_MS=12000 bash tools/perf/shellshock.sh
node game/client/tools/arena-culling.mjs
for map in yard hall crypt; do
  SAVE_SNOW="/tmp/$map.json" node tools/perf/snow.mjs "$map"
done
```

For a baseline, use a separate checkout at bb21a10 and copy only `game/examples/perf-seed.rs` and `tools/perf` there. Compare the snow sample files byte for byte. Report the normal and explosive runs separately, including timeouts. The probe asserts receipt of all 12 fire and hit replies and at least one target voxel change. Use `QUIET=1` for idle controls, and `KIND=1` for rain or `KIND=2` for snow.

## Verification and rollout

- The final focused browser-script suite passed 97 tests. Bot and transport crates passed 19 tests with one ignored.
- The broad client run before the last Tower change passed 1,831 of 1,845. Repeating the 14 failures in isolation on both checkouts gave identical outcomes. One timing test passed both times and the remaining 13 failed on both. The failures include timing thresholds, controls, equipment, appearance and animation expectations. Avoid using a loaded shared VM to set new performance thresholds.
- The broader Rust selection passed 82 tests, ignored 10 and failed one kill-credit assertion. The untouched baseline also returned `Some(2)` where that test expects `None`. This patch leaves scoring unchanged. The failure is in `dm::tests::the_last_to_hurt_the_dead_within_the_time_gets_the_kill`.
- The final 16 targeted Rust tests passed. They include liquid conservation and snow, packed terrain parity, edge spills, worker URLs, helper assignments, live tuning, worn and primed grenades, and rejected shot replay.

A local Chromium smoke test joined Shellshock on Yard (87,944 blocks) and Deathmatch on Crypt (154,649 blocks). Each requested one matching map and started both versioned workers with no page exceptions. This two-mode loading check suppressed draw calls. The first full SwiftShader Yard run logged all meshes submitted after about 77 s under load and stopped responding to the probe. A second full run at 160 × 90 with no bots completed three frames without WebGL errors, roughly 10 seconds per frame while compiling. This software renderer cannot establish interactive frame pacing on hardware GPUs.

The next grid trace should separate spill preparation, simulation, waiting for the Fold3 writer, persistence and CPU descheduling. The current diagnostic groups melting, flames and saving under one wall-clock timer.

Before a production rollout, capture input-to-first-visible-hit and input-to-confirmation p95 and p99 on representative GPUs and real network paths. Include six humans, mixed bot rosters, a late join, a burst at a grenade belt, snowfall, a spill and a destroyed wall. Check wounds, organ state, bleed, ammo, subsequent blast order, kill credit and bot assignment against the same inputs. Record frame gaps alongside server queue age. A faster reply can still miss its frame.

The next investigation is a deterministic replay of the 60-fragment close-hit path. Separate time spent placing bodies, reading Fold3, applying wounds, committing, rebuilding views and waiting for CPU. Any reuse between fragments needs to preserve the preceding fragment's effects. Also check navigation reachability on Yard separately. Avoiding redundant graph work leaves routing policy unchanged.
