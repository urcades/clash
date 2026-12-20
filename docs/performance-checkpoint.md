# Does Fold3 storage change the cost of a grenade chain?

**Yes, on the same machine with identical shots.** After a checkpoint, the nearby fighter scenario took a median 216.3 ms, up from 166.8 ms on a fresh save. The difference between those medians was 49.4 ms. The median percentage increase within pairs was 27.2%. This was CPU-intensive combat on local saves. These numbers do not measure an extra 49 ms of player latency in production.

**Keep the default block size.** A smaller table block target won exactly six of twelve comparisons in every scenario and multiplied resident table index size by about seven. I added a way to repeat this test on the performance branch. Game settings, existing arenas, database format and the Fold3 dependency remain unchanged.

## Results

The [108 timed replays](performance-checkpoint.csv) come from three scenarios. A chain hits one armoured fighter. Nearby has two riflemen 2.13 m apart. Crossfire puts the two armoured targets just 0.5 m apart. The game runs the entire primary hit, fragments and pressure. All figures below use the existing combat path at [5c3b195](https://github.com/urcades/clash/commit/5c3b195).

| Fight | Strikes | Fresh ms | Default ms | 512 ms | Default vs fresh | 512 vs default | 512 wins vs default |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chain | 123 | 89.52 | 114.61 | 115.23 | +30.1% | −2.0% | 6/12 |
| Nearby | 285 | 166.84 | 216.26 | 208.23 | +27.2% | +0.1% | 6/12 |
| Crossfire | 489 | 341.92 | 402.38 | 401.52 | +22.2% | −1.3% | 6/12 |

Default checkpoints used more serving thread CPU than fresh saves in 34 of 36 comparisons. In Nearby the medians were 163.7 ms fresh and 214.4 ms after checkpointing. Median runnable wait was 1.8 ms in each case. The fight appended exactly 650,599 bytes to the log in all three modes. In this sample a longer run queue and a larger volume of writes cannot account for the slowdown.

| Fight | Default index bytes | 512 index bytes | Default cached bytes | 512 cached bytes |
| --- | ---: | ---: | ---: | ---: |
| Chain | 16,676 | 117,409 | 587,605 | 550,673 |
| Nearby | 15,632 | 109,204 | 989,383 | 946,009 |
| Crossfire | 21,436 | 154,040 | 1,118,773 | 1,080,689 |

Index bytes are measured before the shot, cached block bytes immediately afterward. The smaller blocks reduced the cache footprint by less than the growth in index bytes in all three cases. These two counters cover only part of the arena's total memory.

## Which part slowed down?

A [second comparison](performance-checkpoint-stages.csv) alternated the fresh and default stores over twelve Nearby pairs with fragment timers enabled. These numbers describe a separate run. Each stage is summed over 276 fragment strikes, while the total also covers the original shot and pressure. Columns are medians in milliseconds. Compute the difference inside each pair first. Armour is part of setup.

| Work | Fresh | After checkpoint | Paired difference | Slower after checkpoint |
| --- | ---: | ---: | ---: | ---: |
| Setup | 24.29 | 37.47 | +13.48 | 12/12 |
| Of which armour | 17.69 | 28.58 | +10.92 | 12/12 |
| Contact | 29.10 | 29.00 | +0.32 | 7/12 |
| Damage | 37.73 | 43.30 | +5.84 | 11/12 |
| Commit, hooks and cleanup | 22.97 | 22.51 | −0.13 | 6/12 |
| Full simulation | 173.60 | 204.70 | +32.36 | 12/12 |

**Start with the reads that prepare armour.** The [armour timer](../game/src/strike.rs) includes looking up items on the target, reading tuning and materials and building or refreshing the layers. This measurement cannot split those costs further. The next useful test is to count per-fragment inventory range scans and point reads of gear and materials. Check how many hit checkpoint blocks. Compare repeated reads with an experiment that tracks the same items through committed equipment changes. Include disarming, breakage, dropped gear, other players' writes and nested explosions. Keep the existing cold read on any uncertain change.

The [separate experiment reusing collision data](https://github.com/urcades/clash/blob/perf/clash-burst-reuse/docs/performance-burst-reuse.md) saved only a few milliseconds in the contact stage. It used fresh saves in multiplayer. This experiment gives future candidates another condition to meet. A change can look inexpensive in a new match and cost more in one backed by checkpoint tables.

## Why the age of a save matters

The [multiplayer benchmark](../tools/perf/shellshock.sh) normally starts from a new Yard save. The [controlled replay](../game/examples/perf-chain.rs) has traditionally used an in-memory arena. A server that has been running for a while may keep part of the same arena in checkpoint tables. Either 64 MiB of accumulated write-ahead log or 64 MiB of committed memory can trigger a checkpoint with the [pinned Fold3 defaults](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/options.rs#L42-L55).

For a [point lookup in a table](https://github.com/flowercomputers/bog/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/store/table.rs#L428-L456), Fold3 binary searches the index for a block. It then compares entries from the beginning of that block, even when the data is already cached. Smaller blocks should shorten the linear search. They also increase index size and can make range scans more expensive.

## Experiment

The [new replay mode](../game/examples/perf-chain.rs) prepares a fresh, private save for every sample, writes the game format, reopens it and adds the same fighters and gear. All conditions retain the existing write and durability settings. The three conditions use the same executable.

- **WAL** leaves the seed in committed memory backed by the write-ahead log.
- **Default** explicitly checkpoints the seed once with 4,096-byte target blocks.
- **512** checkpoints that same seed once with a 512-byte target.

The timer starts after any checkpoint completes, immediately before the rifle strike. It stops after the chain settles. The comparison measures the cost of **playing on the resulting store**. It excludes checkpoint creation, reopen time, network delivery, projectile flight, bots and client rendering. A table-backed replay starts without an explicit block-cache warm-up. The OS can keep recently written files in memory.

The [driver](../tools/perf/checkpoint.py) compares the full recorded blow log and fingerprints before accepting samples. It checks that the expected table count holds before and after the fight and verifies the configured block target. It discards one warm-up for each mode and scenario. The 12 timed triplets per scenario use all six execution orders twice. Time columns are medians in milliseconds. Percentage changes compare individual trials before taking the median. A win is a strictly lower elapsed time. The CPU field comes from the Linux scheduler and can lag one tick.

## Verification and limits

The fixed runs preserved 123, 285 and 489 ordered strike entries and the recorded state fingerprints in every variant. In a separate check I ran the 16 moving-pose seeds in memory, on a fresh save and with both checkpoint block sizes. All four modes matched the original release's 4,316 ordered strike entries and 16 summaries exactly. I also checked that the three disk modes refuse to reuse an existing directory. The driver tests reject incomplete traces, incorrect settings and mismatched warm-up logs.

This comparison isolates one freshly created checkpoint. Real matches can have a mix of recently written rows and multiple older tables, concurrent subscribers, compaction and a warm block cache. The server was not deployed for this test. Measuring those conditions requires a separate run before changing database defaults.

## Reproduce

Run from the repository root on Linux with a fetched Cargo cache. Allow space for one temporary arena. The driver uses a fresh temporary directory per replay and removes it when the process exits. The Rust example refuses to reuse an existing replay directory. The two extra settings are local to the performance example. They do not affect existing saves or the running game.

```bash
set -eu
cargo build --release --locked --offline -p duel --example perf-chain
taskset -c 1 python3 -B tools/perf/checkpoint.py target/release/examples/perf-chain \
  --repeats 12 > /tmp/clash-checkpoints.csv
python3 -B -m unittest discover -s tools/perf -p 'test_checkpoint.py'
```

For these runs I compiled [the updated example](https://github.com/urcades/clash/commit/757fd19) with Rust 1.93.1 against the existing locked release library at 5c3b195 on Linux. The harness uses Python 3.12. To repeat the additional stage comparison, use the same release example with Node 24. The wrappers put each save in a distinct temporary directory. The following commands leave those test saves under the printed temporary path.

```bash
work=$(mktemp -d)
echo "$work"
export REPLAY="$PWD/target/release/examples/perf-chain"
export TMPDIR="$work"
cat > "$work/run" <<'SCRIPT'
#!/bin/bash
set -eu
CLASH_REPLAY_STORE=$(mktemp -d)
export CLASH_REPLAY_STORE
if [[ $0 == */table ]]; then
  export CLASH_REPLAY_CHECKPOINT=default
else
  unset CLASH_REPLAY_CHECKPOINT
fi
exec "$REPLAY" "$@"
SCRIPT
chmod +x "$work/run"
for mode in wal table; do ln -s run "$work/$mode"; done
CLASH_REPLAY_SESSION=1 CLASH_REPLAY_SCHED=1 CLASH_STATS=1 taskset -c 1 \
  node tools/perf/fragments.mjs "$work/wal" "$work/table" 12 --nearby \
  > "$work/stages.csv"
```
