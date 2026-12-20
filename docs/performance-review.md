# Multiplayer performance review

**The first hit can reach the shooter much sooner. The next hit can still miss its deadline by hundreds of milliseconds.** Start with the second shot in the [420-trigger study](performance-chain-cost.md). In its worst case the server spent 417 ms waiting to dispatch the contact and 4.67 ms handling it. The earlier explosion still occupied the session. This happened with no bots.

This guide covers the integrated changes since [main at bb21a10](https://github.com/urcades/clash/commit/bb21a10). It links the measurements and describes the experiments that stayed out of the runtime. The source of truth for the simulation is still the server. There is no health score, change in projectile speed or reduction in the number of fragments. Tissue, armour, blood loss, pain, fractures and death remain part of the ordered simulation.

**Size of the review.** Of 246 changed files, 109 are reports, traces and data under `docs/`, 52 are under `tools/` or example directories, and 16 more are dedicated tests. The other 69 include engine and browser code, inline tests, instrumentation and the WebAssembly asset. A useful first pass is `git diff origin/main...HEAD -- game/src crates game/client`. The measurements can then be read alongside each subsystem.

## How much improved

These are local comparisons at different stages of the work. The first two rows compare directly against main. The later studies isolate particular changes, with their own reference builds, starting saves, CPU allocations and workloads. The percentages cannot be added or multiplied into an overall speedup.

| Measurement | Before | After | What was timed |
| --- | ---: | ---: | --- |
| [First explosive contact](performance-follow-up.md) | 710, 1,246, 1,455 ms | 34, 44, 47 ms | Three opening replies per build, two players, zero bots, after flight |
| [Server CPU without bots](performance-follow-up.md) | 95.9% | 6.9% | Median share of one core in the clear, non-explosive layout after skipping an unused bot helper |
| [Two grenades, 123 strikes](performance-armour.md) | 534 ms | 211 ms | Fixed replay through the full chain, about 60% less time |
| [Second contact](performance-fragment.md) | 40.8 ms | 14.6 ms | Median after flight in 12 matched pairs with two detonations, about 64% less time |
| [Second trigger to confirmation](performance-surge.md) | 53.7 ms | 38.2 ms | Median including flight in nine matched pairs. Eight pairs improved. P95 across all rounds was still 57.7 ms |
| [Yard navigation graph](performance-queue.md) | 9,388 ms | 1,007 ms | Median build time for 238,245 nodes. Hazard-aware route CPU improved from 892 to 817 ms for 380 queries. Unweighted routes regressed from 707 to 734 ms |
| [First snow frame on Yard](performance-follow-up.md) | 1,088 ms | 71 ms | Seeded client work, excluding GPU, worker and network. All 6,666 sampled snow results across three maps matched |
| [Tower quad indices](performance-follow-up.md) | 35,785,224 B | 1,572,864 B | Estimated buffer storage, about 32.6 MiB saved. This excludes driver overhead |
| [Blood collision checks](performance-primary.md) | 1.64 ms | 1.06 ms | Per simulated frame in a crowded fixture. Separate body mesh rebuilds took 22–25% less time |

**What players can still feel.** Trigger acknowledgement means the weapon accepted a command. Contact latency starts later, when the client submits the trajectory. Confirmation includes both the flight and the time to receive the authoritative projectile result. At 28.3 m and 850 m/s, flight takes roughly 34 ms. The rest of the path has about 16 ms left. Beyond 42.5 m flight alone takes more than 50 ms.

In the [portable control](performance-chain-cost.md), **163 of 204** triggers in complete volleys confirmed within 50 ms. Across both builds tested in that study, **zero of 16** second shots with an armoured bystander met the deadline. Even with ideal scheduling, the median serial CPU cost on the portable build would need to fall by another 53.8% on fresh saves and 64.4% after a checkpoint for those second shots. The original [491 ms follow-up](performance-armour.md) was a median after contact in two three-bot matches on one CPU. A [separate 495.8 ms confirmation](performance-burst-cpu.md#a-half-second-delay-round-by-round) included flight. These measurements show why a faster reply queue alone is insufficient. The 420 attempted triggers include a partial volley. The analysis keeps that trace separate from the complete-match comparison.

The figures above come from Linux loopback Shellshock, replays and component probes. They do not establish deployed latency, hardware frame rates or live Deathmatch performance. They predate the final room and loose-piece changes. No production rollout was performed.

## Review order

1. **Follow a rifle shot.** Start in [session.rs](../game/src/session.rs), [gun.rs](../game/src/gun.rs) and [strike.rs](../game/src/strike.rs). A primary result can be queued after its commit, before the secondary effects finish. Check rejection, duplicate claims, disconnects and an immediate second shot. Confirm that later inputs cannot overtake injury or death. The [round trace](performance-round-trace.md) distinguishes a refusal from a late hit. The client explains flinch refusals and tracks predictions by round.
2. **Check which pose was legal.** [Motion history](../game/src/motion.rs) and [match validation](../game/src/dm.rs) judge queued hits at receipt, retain the interpolation bracket and fence off the previous life after respawn. The [2,860 controlled claims](performance-aftershock.md) removed 376 false rejections and 56 false acceptances. This is an intentional correction to admission. Compare damage only after the same strike has been admitted.
3. **Check the injury and storage invariants.** Review [fragment rules](../game/src/strike/fragment_rules.rs), [armour](../game/src/strike/fragment_armour.rs), [grenades](../game/src/grenade.rs), [severing](../game/src/sever.rs) and [derived counts](../game/src/schema.rs). Watch for stale projections after a cut, armour loss, inventory edit, tuning change, failed write or nested detonation. Each strike still commits separately. The [replay](../game/examples/perf-chain.rs) compares ordered outcomes and selected final table fingerprints.
4. **Check what each listener sees.** [Feeds](../game/src/feeds.rs) share snapshots and coalesce replaceable state during bursts. Direct responses and ordered events have separate delivery paths. [Loose pieces](../game/src/feeds/piece_tests.rs) now format changed rows from Fold3 edits, reuse frozen pose lines and ignore queued changes covered by a joining snapshot. Test a join while an ID is deleted and reused. Map cloning and diffing still scale with the total number of pieces.
5. **Check cross-room waits and compatibility.** [Socket writers](../crates/kit/src/ws.rs) share frame buffers and release the statistics lock before sorting a completed minute. [Routing](../game/src/lib.rs) skips floor locks for unrelated connections. A new arena initializes its motion store independently while same-arena callers share the initializer. Exercise old clients, compressed and plain recipients, reconnects and concurrent arenas. The short single-room trials cannot quantify these last changes.
6. **Check the client and bots.** Compare [navigation and inventory](performance-queue.md), [weather, streaming and rendering](performance-follow-up.md), [terrain edits](performance-fragment.md) and [surface lighting](performance-primary.md). Check that a stale plan hint cannot select the wrong arena, that deferred chunks retain collision and that offscreen geometry can still cast shadows. Review the shared [navigation source](../crates/core/src/nav.rs) alongside the generated browser WebAssembly.

## Where incremental updates help

The [loose-piece probe](../game/src/feeds/piece_tests.rs) compared full and incremental representations on the same committed edit. All [600 measured pairs](performance-pieces.csv) produced equal maps and wire deltas, including the frozen poses. The benefit is largest when most pieces are unchanged. **Rewriting every piece at once was slower** with the incremental path. Resets and fights producing many moving pieces deserve particular attention.

| Pieces | Changed | Pairs | Full median µs | Incremental median µs | Median paired change |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 1 | 200 | 12.46 | 3.90 | -69.1% |
| 64 | 1 | 200 | 177.69 | 11.48 | -93.6% |
| 512 | 1 | 80 | 1434.93 | 97.27 | -93.0% |
| 512 | 32 | 80 | 928.17 | 131.36 | -86.2% |
| 512 | 512 | 40 | 1625.63 | 1888.57 | +16.5% |

This is an isolated comparison on [the piece branch](https://github.com/urcades/clash/commit/ff38e01). It uses the new serializer on both paths, alternates their order and discards one warm-up per case. Full reads, formats, parses and diffs the frame. Incremental receives the edit, updates the cached map, clones it and diffs. The percentage is the median of within-pair changes. The test ran on CPU 2 while client checks were running. Writes, initial snapshots, socket delivery and scheduling the feed thread were outside the measurement. These are component costs, with no claim about match latency. Reproduce with `cargo test --release --locked -p duel --lib -- --ignored --nocapture piece_projection_cost`.

## Save and rollout checks

The [derived Fold3 schema](../game/src/schema.rs) moves **29 → 30** for tissue and material counts. The stored row format stays **102**. Budget for a one-time rebuild on open. A [six-client compatibility test](performance-queue.md#save-compatibility) reopened a disposable older save twice. A large production save still needs a rehearsal. Use a copy, verify seats, mass, buoyancy and injury output, and preserve the original for rollback. The Fold3 dependency revision and deployment build settings are unchanged.

Before deployment, compare both modes on the intended host with real browsers. Record trigger, contact, confirmation and visible feedback separately. Include bots, a nearby third fighter, a checkpointed save, a joining spectator and a moving target that respawns. Keep rejected triggers and failed volleys in the accounting. A fast median alone would miss the dominant failure here.

## Experiments and evidence

- [Storage](performance-store.md), [checkpoint cost](performance-checkpoint.md), [Fold3 publication](performance-fold-feeds.md) and the [transaction budget](performance-chain-cost.md) explain why the database patches remain opt-in. The [compiler experiment](performance-pgo.md) improved some replays but did not reliably improve live opening shots. Neither CPU-specific flags nor profile training are enabled by default.
- The [combined combat candidate](https://github.com/urcades/clash/commit/eae7e7b) reuses equipment, projectile and fracture reads and stops on confirmed armour skids. The [block scan candidate](https://github.com/urcades/clash/commit/5c8577d) lets the resolver stop looking for later contacts. These are separate experiments. Both and a profile-guided build matched the reference across 64 replay cases and **16,952 ordered strikes per build**. The candidates passed 111 and 29 focused tests respectively. No measured live advantage is claimed for them.
- The [three-build driver](../tools/perf/fold-feeds.py) can compare grenade directions using a [loopback-only patch](../tools/perf/fragment-pattern.patch) in disposable worktrees. The game server in this PR has no direction override. With `--pattern-start 1000002`, use the [summary tool](../tools/perf/volley-summary.py) with `--same-opening` to require matching grenade IDs, burst counts and opening strike logs. Bot actions and the simulation clock still vary. The [reproduction guide](performance-chain-cost.md) covers the existing traces, CPU model and deterministic replays.

## Verification

The final combined room and feed sources passed **44 focused Rust tests** across the game and transport crates. One manual performance probe was ignored in that group. The piece branch separately passed 20 release tests and the manual comparison above. All **38 Python tests** and **145 focused client tests** passed. Earlier [combat checks](performance-aftershock.md#verification) covered 324 selected Rust tests. Counts across passes overlap. The full Rust workspace suite was not rerun. A [known kill-credit test](performance-burst.md#correctness-checks-and-exceptions) also fails on the original baseline.

The broad client run used Node 24.24.0 with `node --test --test-concurrency=2 game/client/test/*.test.mjs` on each checkout. The runs overlapped on the same machine. They are useful for comparing failure names and unsuitable for estimating production performance.

| Checkout | Passed | Failed | Total |
| --- | ---: | ---: | ---: |
| Main at bb21a10 | 1,812 | 13 | 1,825 |
| Integration | 1,842 | 11 | 1,853 |

Ten failures appeared in both runs, covering reticle and preview timing, breaks, kit decoding, clone and creature expectations and paired poses. Only main failed the resting-corpse timing test and two HUD/input assertions. The latter expectations were updated on this branch. **The only additional failure on the PR was [the_senses_are_cheap](../game/client/test/senses.test.mjs).** It requires less than 0.05 ms per simulated frame. With both broad runs finished, six isolated runs per checkout on CPU 2 passed 4/6 on the PR and 6/6 on main. The test, its threshold and `senses.js` are unchanged. The cause remains unresolved. Keep it visible in review.

Run these focused checks from the repository root with the locked Rust dependencies, Python 3 and Node 24.

```bash
git diff --check origin/main...HEAD
python3 -B -m unittest discover -s tools/perf -p 'test_*.py'
cargo test --locked -p duel -p kit --lib -- only_melee_sockets_consult_the_floors \
  ws::tests:: feeds:: session::tests::the_pieces wire::tests::pieces motion::tests:: \
  a_blow_finds_its_target_only_where_it_was_within_the_lag queued_blow_checks_the_moving_target_at_receipt
node --test game/client/test/{ammo,gun,gunner,hud,rack,pain,net}.test.mjs
```
