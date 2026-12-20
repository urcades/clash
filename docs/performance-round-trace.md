# Distinguishing a late hit from a refused trigger

**The gun can accept a command even when it sits in the queue for a second. A short interval between incoming frames can still cost a shot.** The new trace measures those delays separately. It changes neither the rifle's rate of fire nor its allowance for jitter.

## Twelve volleys under load

[144 triggers](performance-round-trace.csv) from local Shellshock matches all received fire acknowledgements and impact replies. The benchmark used a third stationary rifleman near the target, no bots and a 28.3 m shot. Other Rust compilations ran at the same time. The shared cgroup reported throttling during nine of twelve matches. This is a diagnostic load test, unsuitable for estimating normal match performance.

In trial 7 the second trigger came **89.27 ms** after the first. The server reader observed a **95.47 ms** gap. The weapon saw 96 ms. The server then spent **1,027.77 ms** between reading the frame and starting the fire handler. The gun accepted the round and the client learned the impact result after **1,043.79 ms**. The queue explains nearly all of that wait.

Each requested cadence has six trials and 66 adjacent intervals. These are nearest-rank percentiles in milliseconds. Gap change is the absolute difference between client send and reader gaps. Clock difference compares the reader gap with the gap the gun actually saw.

| Requested | Median send gap | Median reader gap | Gap change p95 | Max gap change | Max clock difference | Max dispatch after first |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 90 | 89.62 | 89.68 | 4.26 | 14.95 | 1.29 | 1,027.77 |
| 83 | 82.97 | 83.13 | 2.75 | 22.70 | 1.01 | 668.45 |

The client reported no pending WebSocket bytes immediately before any trigger. No send call took longer than 0.69 ms. No command was more than 16 ms early by the weapon clock. These runs did not reproduce the earlier unsolicited rejections.

## Deliberate delay before the first send

In [three additional matches](performance-round-trace-pause.csv), I paused the benchmark client once between the first trigger and the first WebSocket send. The second trigger remained scheduled against the start of the first. The requested pause can overrun on a busy CPU. Measured first delay includes the work from trigger until send. Times are milliseconds.

| Trial | Requested pause | Measured first delay | Trigger gap | Send gap | Reader gap | Early | Dispatch | Round two |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 15 | 31.23 | 90.25 | 59.07 | 59.40 | 23 | 649.66 | Accepted |
| 2 | 48 | 63.57 | 88.78 | 25.25 | 25.21 | 58 | 0.07 | Refused |
| 3 | 48 | 49.58 | 88.18 | 38.61 | 37.50 | 45 | 601.45 | Refused |

A 23 ms lead is legal. A 45 or 58 ms lead is outside the rifle's 27 ms allowance. Both refused contacts got a specific error because their projectiles were never in flight. The other 34 rounds completed and the replies stayed aligned with the correct round IDs. This reproduces the signature of the earlier error with a known cause. It does **not** establish that a client pause caused the original failures. A real capture with send gaps near 90 ms and much shorter reader gaps would point to the path from send to decoded frame.

To repeat these three controls, use the same environment as the command below with `CADENCE_MS=90` and set `CLASH_FIRST_SEND_PAUSE_MS` to 15, 48 and 48 on successive launches. This flag requires tracing and an explicit cadence. The trace CSV records the requested pause. Keep these controls out of speed comparisons.

## How to read a rejection

A shot can be late even when the gun accepts it. A refused trigger creates no projectile, so its later contact cannot produce a hit. This report follows the [previous examples](performance-fold-feeds.md#a-missing-shot-has-a-different-failure-mode), where the timing of a rejected round could only be inferred from the fire error.

The [client](../tools/perf/shellshock.mjs) records each trigger, the beginning and end of the WebSocket send call, pending bytes, contact submission, replies and specific errors. The [session](../game/src/session.rs) records completion of each incoming fire frame on the reader's clock, handler dispatch, the timestamp used for gameplay and whether the command succeeded. The [gun code](../game/src/gun.rs) reports the deadline it saw **inside** that transaction. A second database read could observe a different deadline. The new record is logged after the handler, outside the writer. The server requires both `CLASH_STATS=1` and `CLASH_TRACE_ROUNDS=1`. No client timestamps are sent to the server.

[Join by body and round](../tools/perf/round_trace.py) even when the command is refused. A missing response stays blank. Later replies no longer trigger an out-of-order warning just because an earlier response was lost. A genuine reversal of two replies still fails the benchmark. Use the dedicated round trace for a partial volley. The older summary arrays contain successful replies in arrival order.

- `send_gap_us` is time between client calls. `received_gap_us` is time between complete decoded fire frames. Their difference measures how much the interval changed. The clocks have different origins. It cannot give absolute one-way latency.
- `contact_latency_us` measures the time from submitting the trajectory to receiving an impact result. `impact_dispatch_us` measures how long the contact command waited on the server. `impact_reply_us` measures time in the handler until it enqueues the result. `impact_followup_us` covers the work afterward, which can overlap the next projectile's dispatch wait. The trace matches committed contacts to attempts by shooter and round. An absent reply or unreported CPU counter stays blank.
- `buffered_before` and `buffered_after` report bytes pending at the client WebSocket. They do not measure kernel queues or time in transit.
- `at_gap_ms` is the difference in timestamps passed to the weapon code. It should track the reader gap, even if the session was busy. `dispatch_us` measures that wait. `handler_us` extends through the tracer broadcast, which can occur after the fire acknowledgement was enqueued.
- `early_ms` is the deadline minus the timestamp passed to the weapon, before applying the allowance. A first round with no deadline leaves the field blank. For the 83 ms automatic rifle a value above 27 ms causes refusal. Intervening injuries or a lost gun can also prevent firing. This patch leaves all gameplay decisions on the server.

## Reproduce the trace

Run in a Linux checkout with Node 24, Rust, an up-to-date client and the pinned dependencies available. This uses the diagnostic branch, before the separate socket reader patch. The launcher sets the server statistics flag and prints the temporary directory on stderr. A failed volley exits nonzero and retains the same records if it reached the reporting step.

```bash
cargo build --release --locked --offline -p duel --bin duel --example perf-seed
export CLASH_TRACE_ROUNDS=1 WARMUP_MS=1800 SERVER_CPU=0,1 CLIENT_CPU=3
export FIXED_SEATS=1 CLOSE_SEATS=1 NEARBY_SEAT=1 HUMANS=3 BOTS=0
export KIND=0 HEIGHT_MM=1040 WINDOW_MS=3200
for i in {1..12}; do
  export CADENCE_MS=$(( i % 2 ? 90 : 83 ))
  status=0
  bash tools/perf/shellshock.sh 2>"trial-$i.log" || status=$?
  dir=$(sed -n 's/^Benchmark files in //p' "trial-$i.log")
  echo "trial $i exit $status saved in $dir"
  python3 -B tools/perf/round_trace.py "$dir" >"rounds-$i.csv"
done
python3 -B -m unittest discover -s tools/perf
```

In the combined CSV the four extra columns give the trial number, requested cadence in milliseconds, cgroup throttling count over the observation window and position in the volley. The CPU counter is shared with unrelated work. Run in an otherwise idle environment for timing comparisons.

## Fewer reads without a wait

The [socket](../crates/kit/src/ws.rs) previously asked the TCP stream for the two-byte header, optional extended length, mask and payload separately. A single persistent Rust `BufReader` now sits between the frame decoder and each incoming TCP stream. A read can supply bytes for all those fields and the next frame if already available. It can also return just part of a header. The decoder still emits each frame as soon as it is complete. This adds a buffer per active socket, typically 8 KiB, with no flush timer or change in frame order.

The [Kit tests](../crates/kit/src/ws.rs) use an in-memory stream to count calls to the underlying `Read` implementation. Each message below is masked. For the first three rows a fresh stream contains exactly one frame. For the last row every byte of all three is available on the first read.

| Input | Direct | Buffered |
| --- | ---: | ---: |
| 42-word pose | 4 | 1 |
| Fire | 3 | 1 |
| Nine-sample rifle contact | 4 | 1 |
| All three back to back | 11 | 1 |

This counts work at the stream boundary. Live TCP segmentation can require additional reads. The result cannot establish that buffering prevents a missed deadline. The server's reader is already independent of the simulation and neither version waits for another message to arrive.

The tests also split the input into chunks of one, three and seven bytes and check plain and compressed text, ping, extended binary and close frames. Across Kit, 19 tests passed and one was ignored.

```bash
cargo test --locked --offline -p kit
cargo test --locked --offline -p kit buffered_input_read_counts -- --nocapture
```

### Combined checks

I ran the gun and session tests on the combined source. Twenty-five passed and five were ignored. These include sustained fire limits, accepting a full magazine with frame jitter, expiring late credit, reply ordering around a belt explosion and keeping the newest queued pose. The sixteen Python benchmark tests passed, including missing samples, duplicate IDs and a refusal between successes. The full game suite was outside this pass.

```bash
cargo test --locked --offline -p duel --lib -- gun::tests:: session::tests::
node --check tools/perf/shellshock.mjs
```
