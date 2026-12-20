# How much delay comes from a grenade chain?

The [next pass](performance-primary.md) measures first-hit armour preparation and second-shot queues, then compares two client optimizations.

**In twelve matched Shellshock pairs, median second contact fell from 40.8 to 14.6 ms.** The first rifle shot triggered two grenades, then the client fired again at a requested 90 ms interval. Contact p95 across all rounds in those pairs fell from 40.5 to 26.5 ms. The server returned 142 of 144 contacts within 50 ms, up from 140.

**The trigger-to-confirmation goal is still open.** Counting flight, close-range confirmations within 50 ms rose from 92/108 to 96/108 in matched pairs. The clearest improvement was at 28.3 m without bots. With three bots the median second confirmation reached 49.3 ms, but only 2/4 were within budget. Long-range second contact got worse in the matched comparison. A distant projectile at the current speed spends more than 50 ms in flight alone.

Across every complete volley, 199/204 contacts met the target, up from 192/204. The 95th percentile fell from 55.4 to 26.5 ms for contact and from 83.1 to 48.9 ms for the initial trigger acknowledgment. Workload differences exaggerate the overall improvement. Read the matched rows first. The timings are local Linux loopback measurements. The shared cgroup registered no quota throttling during the 34 complete windows. They do not establish deployed or on-screen performance.

## Live Shellshock on two logical CPUs

The [complete record](performance-fragment-final.csv) includes every attempt. In each row the previous release comes first. Times are in milliseconds.

### Matched volleys with two 60-hit bursts

| Range and bots | Pairs per build | First contact | Second contact | Second from trigger | Second from trigger ≤50 ms | Contact p95 | All contacts ≤50 ms |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 3 bots | 4 | 14.2 → 18.7 | 21.0 → 15.0 | 55.3 → 49.3 | 2/4 → 2/4 | 40.5 → 23.5 | 46/48 → 48/48 |
| 28.3 m, no bots | 5 | 28.6 → 25.2 | 33.2 → 8.2 | 67.9 → 44.9 | 0/5 → 3/5 | 33.2 → 25.2 | 59/60 → 60/60 |
| 102.5 m, 3 bots | 3 | 22.0 → 28.2 | 49.7 → 52.8 | 171.3 → 174.2 | 0/3 → 0/3 | 49.7 → 52.8 | 35/36 → 34/36 |

### What occupied the server in the same pairs

| Range and bots | First follow-up | Follow-up CPU | Runnable wait | Second dispatch wait | Second handler | Bot pose gap p95¹ |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 3 bots | 90.7 → 86.7 | 69.8 → 65.9 | 15.7 → 21.2 | 17.1 → 12.5 | 2.1 → 2.1 | 64.2 → 64.2 |
| 28.3 m, no bots | 94.2 → 71.9 | 86.1 → 63.8 | 15.2 → 7.6 | 30.5 → 5.9 | 1.9 → 1.9 | - → - |
| 102.5 m, 3 bots | 113.9 → 107.1 | 90.9 → 87.5 | 21.8 → 14.9 | 46.8 → 49.9 | 1.9 → 2.8 | 64.4 → 64.6 |

¹ Median of per-volley p95 gaps between observed bot poses, including delivery and client scheduling. A dash means no sample.

### Every complete volley, including other explosion patterns

| Range and bots | Complete / attempts | Fire ack p95 | Contact p95 | Contacts ≤50 ms | Trigger to confirmation p95 | From trigger ≤50 ms |
| --- |  ---: | ---: | ---: | ---: | ---: | ---: |
| 28.3 m, 3 bots | 7/8 → 8/8 | 57.0 → 58.2 | 81.9 → 26.5 | 79/84 → 93/96 | 116.4 → 60.5 | 70/84 → 85/96 |
| 28.3 m, no bots | 5/5 → 5/5 | 61.0 → 19.9 | 33.2 → 25.2 | 59/60 → 60/60 | 67.9 → 59.4 | 50/60 → 54/60 |
| 102.5 m, 3 bots | 5/6 → 4/6 | 161.9 → 50.8 | 130.8 → 47.6 | 54/60 → 46/48 | 252.2 → 171.1 | 0/60 → 0/48 |

### Which inputs still wait?

- At 28.3 m with bots, the four matched pairs had the same median second handler cost of 2.1 ms. Median dispatch wait fell from 17.1 to 12.5 ms. **Only two second confirmations out of four met the trigger budget on each build.** The candidate took 37.1, 60.5, 52.0 and 46.7 ms. An improvement in the median alone says little about consistency.
- Two other close candidate volleys generated 210 and 220 fragment strikes. Their second contacts took 113.4 and 147.2 ms, including 111.2 and 145.5 ms waiting for dispatch. The first follow-ups took 178.9 and 222.9 ms, including 140.0 and 177.8 ms of thread CPU. The session is still busy when the next contact arrives. A total fragment count can include bot fights elsewhere, so check the burst list and per-shot follow-up in each row.
- At 102.5 m the matched median second contact **increased** from 49.7 to 52.8 ms. The candidate's first contact also rose from 22.0 to 28.2 ms. In pair six the first handler took 44.9 ms. Strike setup used 30.7 ms of that, including 22.5 ms placing armour. The next contact waited 77.7 ms before dispatch. The full-volley comparison includes large bursts on the reference and no corresponding large bursts on the candidate. It overstates the benefit at this range.
- Four attempts were excluded from timing summaries. One reference shooter flinched and three runs failed an assertion before producing a volley result. The old harness recorded just the first line of the assertion. Future runs now name missing bots or rifle rounds there. These failures stay in the CSV. Their exact causes cannot be recovered from that line.

## Where the next 10 ms matter most

**Eleven of twelve late close-range confirmations in the matched candidate volleys were the first or second shot.** One of the next 90 confirmations missed the target.

| Trigger position, matched at 28.3 m | Median from trigger | Within 50 ms |
| --- | ---: | ---: |
| First | 62.3 → 56.2 | 2/9 → 2/9 |
| Second | 63.1 → 46.7 | 2/9 → 5/9 |
| Third through twelfth | 38.2 → 37.8 | 88/90 → 89/90 |

1. **Start with the first armoured contact.** Measure the cold `item_voxels` range scan separately from placement and collision. Test retaining a bounded projection of the worn items in bone coordinates across shots. Refresh from committed item changes, update world positions from the current pose and fall back to a fresh scan on changed ownership, material, missing updates or respawn. Include an untouched, moving target in the benchmark. Repeated shots into the same damaged target are cheaper.
2. **Reduce the CPU cost of a multi-target chain.** Profile the cost of connectivity after severing and the live capability checks during equipment release. Try reusing voxel ownership during wound matching and measure whether repeated reads trigger extra Fold3 dataflow work before commit. Include broken grips, a lodged shaft, fainting and death midway through a burst. Changing the order of an explosion and a player's next input can change who wins.
3. **Measure what the player sees.** Carry the round ID through socket transmission and the first rendered hit effect. Repeat with a production-like CPU quota, real network delay, moving opponents and melee Deathmatch. These tests exercise Shellshock and shared simulation code. They give no direct estimate of melee or browser frame latency.

## What changed

- **Breaking the level.** In a sampled Ring replay, repeated reads of the entire table of changed blocks dominated terrain damage. The blast already has its target list. Each crack, crater or ignition now reads its block from the same committed Fold3 snapshot. A disappearing support still loads the layout and overlays the removal before computing what falls. Rounds, beams and melee share that logic.
- **Finding contacts.** The armour placement step already knows where the body ends and the armour begins. Reuse that boundary. A hole inside a limb can leave the bone's bounds unchanged. Refill the contact grid in placement order, retaining the last occupant of each cell, only if all six faces still exist. Rebuild on any changed extent or missing bone.
- **Damage and logging.** Read the pre-strike nerve mask on the first tissue effect for that body. Build the adjacent-eye lookup only for skin that can bruise. Use the material index already read for an armour cell when describing it in the blow log. A target with zero fragment intersections needs no temporary ammunition.
- **Order and authority.** The damage model, weapon timing, projectile speed, fragment limits, bot frequency and transaction boundaries for strikes are unchanged. Each fragment still sees the state left by previous strikes. This matters when a fragment detonates another belt grenade in the middle of a burst.

## What the clocks measure

The [previous pass](performance-pacing.md) describes the harness in detail. The new runs use the same seats, a 1.8 s warm-up, twelve triggers at a requested 90 ms interval and a synthetic contact path at 850 m/s. The two clients run on CPU 3 and the server with native bots on CPUs 0 and 1. Each trial starts a new local server. Trial order alternates within each scenario. No builds or other benchmarks run during the live trials.

- **Contact** starts when the client sends the contact path after flight. It ends on receipt of the authoritative primary reply. **Confirmation** starts at the trigger and ends on that same reply. Flight alone takes about 34 ms at 28.3 m and 121 ms at 102.5 m. Only the short range can fit the entire trip in 50 ms at the current speed.
- **Follow-up** spans the time from queueing the first primary reply until the first handler finishes secondary damage. That work can block dispatch of later inputs. It can overlap flight and is not added to reported contact times. **Runnable wait** is Linux scheduler delay on the serving thread. **CPU** counts execution on that thread.
- **Complete** requires correct starting poses, all twelve trigger acknowledgments and contact replies, corresponding server traces, a target update and no observed errors. **Matched** additionally requires both sides of a pair to complete exactly two 60-hit fragment bursts between their first two rifle hits and no other fragments. This controls burst count. Seeds, damage, bot behavior and scheduling can still vary. Individual shots in a volley share conditions.
- Tables show reference → candidate, in milliseconds unless stated. Medians use one value per volley. P95 pools individual measurements and uses nearest rank. Counts at 50 ms use the recorded precision. Loopback omits WAN delay, browser rendering, display latency and production resource limits.

## Fixed workloads

[Raw paired times](performance-fragment-replays.csv) exclude setup of the arena, verification and one warm-up pair. Each comparison alternates which executable goes first. The timer around the initial rifle strike includes every nested burst and blast. It measures the cost of finishing the work, which can continue after a client gets its primary reply.

| Scenario | Strikes | Median before | Median after | Change | Faster pairs |
| --- | ---: | ---: | ---: | ---: | ---: |
| Bare, one burst | 60 | 52.5 | 52.2 | −0.4% | 6/11 |
| Power armour, one burst | 60 | 71.6 | 67.7 | −5.3% | 9/11 |
| Ring, one fighter with two grenades | 123 | 134.0 | 98.2 | −26.8% | 11/11 |
| Yard, two fighters with four grenades | 489 | 390.7 | 407.2 | +4.2% | 4/9 |

The candidate was slower in the first Yard comparison. Its worst candidate run took 763.6 ms, and removing that run would still leave considerable variation. I retained all nine pairs. The reference used the new fixture linked directly with rustc and the candidate used Cargo. To investigate, I linked the same example against both release libraries with identical rustc flags and collected separate scheduler counters.

### Checking gameplay

The new `--crossfire` fixture puts two armoured fighters half a metre apart in the Yard gallery near coal. A single rifle round triggers four grenades. Each fighter receives 240 authoritative fragment strikes and four blast strikes. The fixture checks ignition, terrain damage and empty grenade belts. A Fold3 subscription captures the full strike stream and checks the retained suffix, since the ordinary log holds only 256 events. The subscription adds measurement overhead on both sides.

The [32 additional seeds](performance-fragment-seeds.csv) cover one or two bursts in the Ring and three or four in the Yard. Both releases produced identical strike and explosion fingerprints, final state fingerprints and **8,755 matching blow-log entries**. The state checks include tissues, severed pieces, breaks, wounds, blood, pain, deaths, armour, equipment and, in the Yard, changed blocks and fire. Both fixed cases also matched on every measured pair. These are regression checks for the sampled paths.

The release build passed with the checked-in client WebAssembly embedded. Selected tests passed for 235 Rust game cases and 91 client cases. Eleven ignored Rust probes were left out. The new regression tests compare cold and reused contact grids, including overlapping occupants and shrinking bounds, and exercise repeated damage in a transaction followed by the loss of a support and the fall of five blocks.

### Repeat with the same compiler invocation

In the [17-pair Yard repeat](performance-fragment-repeat.csv), median elapsed time went from 387.0 to 378.9 ms and thread CPU from 384.6 to 376.8 ms. The candidate was quicker in 9/17 pairs by elapsed time and 10/17 by CPU. Median runnable wait was 5.0 ms on both sides. The largest waits were 107.4 and 79.5 ms respectively. The [separate stage runs](performance-fragment-stages.csv) below were effectively tied on total Yard time. **There is no reliable four-grenade speedup here.** Scheduling noise alone does not explain away the high cost. Both builds still spend hundreds of milliseconds on CPU.

| Scenario, nine instrumented pairs each | Total | Setup | Of which armour | Contact | Damage | Finalization | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Ring | 135.0 → 103.0 | 11.7 → 11.1 | 7.2 → 6.8 | 19.7 → 17.8 | 38.4 → 35.8 | 7.2 → 7.2 | 57.7 → 30.4 |
| Yard | 402.1 → 402.3 | 48.1 → 46.4 | 31.1 → 29.8 | 83.1 → 76.9 | 149.2 → 151.7 | 37.0 → 36.3 | 82.6 → 85.3 |

Each row shows medians of per-replay totals. The stage counters cover committed fragment strikes only. Finalization starts just before returning from the write closure and includes cleanup and commit. Other is elapsed time less entry, setup, contact, damage and finalization. It includes the rifle hit, blast hits, terrain, ammunition and work outside the individual strike timers. Armour is part of setup. Medians need not add up. Linux scheduler counters can lag a tick and were read outside the elapsed timer.

In a separate diagnostic on the Ring, I sampled stacks during 35 repetitions per build using a Linux process CPU timer and a native backtrace. The number of samples with `matter::blast_block` on the stack went from 250/1,175 to 2/893. This is evidence for the large reduction in work outside the fragment timers on that map. Sampling and inlining affect attribution. The paired timings above were collected without the stack sampler.

## Reproduce

Use Linux, Rust 1.93.1, Node 24.24.0 and the same client WebAssembly. The reference is [2d363fd](https://github.com/urcades/clash/commit/2d363fd). Its existing release binaries came from a8e3d0e, which has the same runtime. The candidate server was built from [8190044](https://github.com/urcades/clash/commit/8190044). Use the new perf-chain example in both checkouts to include the multi-target case. In this comparison that example was linked against the reference release library. The other reference replays used the original example binaries.

Set `BASE` to a disposable checkout of the reference and `NEW_TREE` to the checkout with these changes. Run from the new tree. Change CPU IDs and port as needed. Use an idle host and run one comparison at a time.

```bash
cp "$NEW_TREE/game/examples/perf-chain.rs" "$BASE/game/examples/perf-chain.rs"
for tree in "$BASE" "$NEW_TREE"; do
  (cd "$tree" && cargo build --locked --release -p duel --bin duel \
    --example perf-seed --example perf-chain --example perf-fragments)
done
old="$BASE/target/release"
new="$NEW_TREE/target/release"
compare() {
  local program=$1
  shift
  taskset -c 0 node tools/perf/fragments.mjs \
    "$old/examples/$program" "$new/examples/$program" "$@"
}
compare perf-chain 11
compare perf-fragments 11
compare perf-chain 9 --crossfire
CLASH_REPLAY_SCHED=1 compare perf-chain 17 --crossfire
CLASH_REPLAY_SCHED=1 CLASH_STATS=1 compare perf-chain 9
CLASH_REPLAY_SCHED=1 CLASH_STATS=1 compare perf-chain 9 --crossfire
for tree in "$old" "$new"; do
  "$tree/examples/perf-chain" --sweep | grep '^seed=' > "$tree/ring.txt"
  "$tree/examples/perf-chain" --crossfire --sweep | grep '^seed=' > "$tree/yard.txt"
done
diff -u "$old/ring.txt" "$new/ring.txt"
diff -u "$old/yard.txt" "$new/yard.txt"

volley() {
  WARMUP_MS=1800 PORT=19762 SERVER_CPU=0,1 CLIENT_CPU=3 taskset -c 3 \
    python3 tools/perf/volley.py "$old/duel" "$new/duel" \
    "$new/examples/perf-seed" --cadence-ms 90 "$@"
}
volley --pairs 8 --case 2,3,1040 --close > battle.csv
volley --pairs 6 --case 2,3,1050 > rapid.csv
volley --pairs 5 --case 2,0,1040 --close > near.csv
python3 tools/perf/volley-summary.py battle.csv
python3 tools/perf/volley-summary.py --paired battle.csv
```

For the direct-link repeat, both example binaries used the same command with their own release library and dependency directory.

```bash
for dir in "$old" "$new"; do
  rustc --edition=2024 --crate-name perf_chain -C opt-level=3 \
    --extern duel="$(ls "$dir"/deps/libduel-*.rlib)" -L dependency="$dir/deps" \
    game/examples/perf-chain.rs -o "$dir/perf-chain-direct"
done
CLASH_REPLAY_SCHED=1 taskset -c 0 node tools/perf/fragments.mjs \
  "$old/perf-chain-direct" "$new/perf-chain-direct" 17 --crossfire
```

Use clean release directories with one duel library each. Use the same seed executable for both sides. The archived matches use the shared seed from the previous comparison. The two summary commands also work with the combined CSV.
