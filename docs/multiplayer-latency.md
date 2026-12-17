# Multiplayer latency

## Where a shot spends time

Deathmatch and Shellshock have separate durable Fold3 arenas and independent match keepers. Each match shares its writer among human actions, bots, environmental simulation and roster management. Deathmatch uses the Node helper. Shellshock normally uses the native Rust host. Both play through local WebSockets and use the same action handlers as a human.

1. The browser runs movement and projectiles in `game/client/main.js`. A trigger starts recoil, sound and a predicted flight. It sends `fire` with the selected round. The server checks ownership, hand function, ammunition and timing, commits the flight, replies `fired`, then tells other clients to draw a tracer. That acknowledgment means the weapon fired.
2. The shooter advances the round against the scene it saw. A body contact sends a separate `shot` with a sampled path and target pose. The browser can show predicted contact immediately. Flight time, frame scheduling and aim matter even on loopback.
3. The session reader timestamps each message. The handler keeps the newest incoming pose per body under backlog while retaining action order. `dm::check_blow` checks the reported target position against recent motion history using the arrival time, interpolation allowance, measured round trip and bounded rewind. This is a plausibility check on client-reported placement. The server does not replay an entire historic world.
4. `strike::apply_shot` validates the round and path and resolves armour, tissue and organ damage in a transaction. A hit can be stopped by armour, incapacitate immediately or cause later death through bleeding. The result, voxel changes, wounds, capabilities, equipment and death reach clients via separate replies and subscriptions. Those streams can arrive in different orders.
5. WebSocket delivery is reliable and ordered per connection. A large message ahead of a hit delays that hit. The browser also needs main-thread time to decode messages, update meshes and draw. Server execution time alone misses both delays.

## Changes on this branch

- **Incremental inventory.** The pinned Fold3 schema API provides ordered before/after changes and snapshot epochs. A match client sends `arrows~` before `items` to opt in. The initial full floor is the baseline. For ammunition-only commits, `feeds.rs` sends the existing arrows format with changed rows only. A row of `-1 <id>` removes a spent round. Mixed commits, reloads involving other inventory, resync requests and new connections can replace the full baseline. Commits covered by that snapshot cannot be replayed over it. Legacy clients still receive full floors. This requires no schema or data migration.
- **Less work on fire.** A rack subscription checks both sides of a move. Pure ammo changes skip recomputing held equipment and weighing every armour voxel. The item stream wakes on movement instead of waiting up to 200 ms on the voxel stream. Secondary subscriptions are checked on a 16 ms timeout. This bounds idle waiting only. CPU scheduling, storage and lock contention can still add delay. Tuning lookups reuse indexed key definitions and still read overrides from the transaction snapshot.
- **Poses.** While humans are seated, each roster adjustment creates or retires at most one bot. There is an opportunity to relay poses and process actions between transactions. Pose validation reads all four movement limits in one snapshot. On stable links, the adaptive interpolation floor defaults to 40 ms, formerly 70 ms. The 100 ms ceiling, jitter response, short extrapolation and damage validation bounds remain. Existing tuning overrides win. The second-largest delay is found in one pass, including ties.
- **Presentation.** The first inventory snapshot gates the first multiplayer draw. Camera culling now includes placed opponents and their attached shells, leaving collision and simulation active. A WebGL fence lets the game skip a redundant draw when the previous one is pending. Sustained slow frames lower the pixel ratio cap and reduce shadow passes. Quality returns after sustained headroom. The painted look, fog, injury and blood systems remain. A rejected trigger identifies the round so unrelated shots survive.

## Reproduce locally

Build with `cargo build --release --locked -p duel` and use Node 24.24.0. Run the binary in a disposable directory because joins, ammunition, wounds and tuning persist. Use one fresh store per comparison.

```sh
server="$PWD/target/release/duel"
run_dir=$(mktemp -d)
(cd "$run_dir" && CLASH_STATS=1 PORT=8094 exec "$server")
```

From the checkout in a second terminal run one of the following.

```sh
PORT=8094 node game/client/tools/match-latency.mjs --no-bots
PORT=8094 node game/client/tools/match-latency.mjs
PORT=8094 node game/client/tools/match-latency.mjs --melee
```

Use `--legacy` with the old binary. The `--no-bots` option persists a zero bot limit in the local match and waits for its roster to settle. In a live bot run the shooter can be disarmed or killed. Check errors and counts before comparing timings. The melee run checks pose delivery only.

The probe joins two sockets, streams poses and submits twelve synthetic rifle contacts against a stationary target in Shellshock. It reports pose gaps during initial roster changes separately from those during play. With `--no-bots` on this branch it also reconstructs ammunition from the incremental messages and checks it against a fresh snapshot after the burst. It measures inter-arrival gaps for pose frames, trigger to acknowledgment, trigger to observing a flying round, and contact to server reply. Full snapshots can miss an entire short flight. The byte count covers decoded floor and ammo payloads on the shooter during measurement, including other players. It excludes compression, headers, voxel meshes and unrelated messages. The target's change count includes any source of damage. This is a protocol benchmark. It does not measure real aiming, GPU throughput or WAN latency.

## Local release measurements

Three runs per build, 12 shots per run, server pinned to one CPU, fresh store per run. The baseline was `b26a7a0`. The probe forced the bot limit to zero on connect. Warmup includes that roster change. Shooting began after both clients saw two players. The match draws spawn points and equipment, so the simulations aren't identical.

| Measure | Main | Branch |
|---|---:|---:|
| Largest warmup pose gap per run, seconds | 2.82, 5.02, 6.68 | 1.12, 1.33, 2.50 |
| Pose gap p95 during play per run, ms | 35.5, 33.3, 33.2 | 37.7, 35.6, 32.1 |
| Trigger acknowledgment median per run, ms | 1.0, 0.8, 0.6 | 0.8, 0.8, 0.8 |
| Flying rounds observed in inventory | 0 of 36 | 36 of 36 |
| Decoded inventory bytes across all bursts | 320,718 | 36,991 |
| Contact reply median per run, ms | 10.7, 11.5, 12.7 | 13.9, 12.2, 11.0 |
| Worst contact reply per run, ms | 83.3, 42.5, 33.0 | 81.3, 67.9, 34.1 |

The inventory feed used 88% fewer decoded bytes. Its median time to show a flight was 0.8–0.9 ms on the branch. Both builds acknowledged all 36 triggers and returned all 36 contact replies. The samples show no consistent speedup in damage resolution. The worst pose gap during forced bot retirement was smaller but still severe. That measurement is the interval between successive observed pose messages, not the total time to finish retiring bots. A separate run with concurrent tests saw a 3.44 s gap even with the change.

Seeing a flying round indicates that the inventory projection kept up with a short flight. It does not imply a hit. The original server could acknowledge a shot and apply a wound before the full floor feed next sampled the inventory. No damage, blood or armour rules were removed to obtain these results.

A separate Shellshock run used a loopback TCP proxy delaying data by 40 ms per direction. With 12 shots the median trigger acknowledgment was 81.1 ms and median contact reply was 92.2 ms, with a maximum of 105.9 ms. The client reconstructed the same ammunition as a fresh snapshot. This check adds fixed delay only.

With bots enabled on the final build, a short Deathmatch run saw a 34.3 ms p95 pose gap. Shellshock saw 34.9 ms and returned all 12 contacts with a median of 12.7 ms and maximum of 66.6 ms. Under concurrent test load, those p95 gaps reached 84.9 and 96.3 ms respectively. Deathmatch was a pose smoke test only. These short runs do not establish a production latency bound.

The cloud browser used software WebGL. A development smoke check reached the first floor and sent a rifle burst, but rendering still stalled. There is no hardware frame-rate result or production trace here.

## Production checks

Compare the same map, roster, weapon and hardware at similar match ages. Include joins, respawns, sustained fire, both modes active and a slow receiving client. Collect several hundred contacts per condition before interpreting tail percentiles. Check these together.

- Use `?dm&guns&hitscheck` or `?dm&hitscheck` for the client's contact and feedback timing. Capture browser frame times and WebSocket traffic, including refused actions.
- Compare the server's `shots: waited`, `checked` and `judged` with the client's timings. These process-wide counters include bots and both modes. A fast check with a slow queue points to earlier work on the session, the match mutex or the shared writer. A fast reply with late display points to delivery or rendering.
- Repeat under latency and jitter. The current WebSocket transport can still queue reliable bulk data ahead of newer poses. Moving poses to an unreliable channel would require independent baselines, sequence numbers, recovery and hosting support. Never drop damage, inventory or other ordered deltas to catch up.
- Watch roster changes specifically. Removing even one bot still holds the match mutex across a large database transaction. Respawning also calls `lay_and_seat` while holding the mutex. Profile the waiting time, voxel deletions and projection updates separately. A future split needs a reserved seat and a life identifier so a stale packet cannot hit a replacement body while work is in progress.

## References

- [Bogkit](https://github.com/flowercomputers/bogkit) and the [pinned Fold3 subscription implementation](https://github.com/flowercomputers/bogkit/blob/81cc0704ad7f4d69d1255e05b4145428697577b7/src/schema/subscribe.rs). The checkout uses the earlier `flowercomputers/bog` dependency name.
- [QuakeWorld client prediction](https://github.com/id-Software/Quake/blob/master/QW/client/cl_pred.c) informs the separation of immediate local response and authoritative correction.
- [Quake III snapshot deltas](https://github.com/id-Software/Quake-III-Arena/blob/master/code/server/sv_snapshot.c) show how to retain a baseline and transmit changes. Ordered WebSockets let Clash use the last sent inventory on that connection.
- [Source SDK lag compensation](https://github.com/ValveSoftware/source-sdk-2013/blob/master/src/game/server/player_lagcompensation.cpp) accounts for both network latency and interpolation and bounds the amount of history trusted.
