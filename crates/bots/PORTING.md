# Porting the bots' host to Rust (slice 6)

What the native host does of the page's bots' host, part by part. The
check for every part: a recorded match replayed through both
(`cargo run --release -p clash-bots --bin replay -- rec.jsonl` and
`node game/client/tools/bots-replay.mjs rec.jsonl`) sends the same lines,
by frame. `tools/replay-match.sh` (to come) prints how many lines of each
kind match so far.

Recording a match: see the thread notes (BOTS_RECORD, CLASH_NODE=node 24,
an idle human seated through /dm/join and /ws?dm=).

## Done

- The recording's reader (`rec.rs`), the keyed random streams (`rng.rs`,
  bots-replay.mjs's `seeded`), the replay (`bin/replay.rs`).
- `dm-ping` answered `dm-pong <t>` (main.js 4980).
- net.js's decoding (`net.rs`, `json.rs` for JSON.parse with JavaScript's
  key order): every message of the recorded Shellshock match decodes, and
  the same ones fail as in net.js (`bin/decode.rs`).

## To port (Shellshock first, from V8 coverage of a recorded match)

- main.js: what each message does to the page's world; the frame (the
  ghost player's part only where it touches the bots); npcThink's glue,
  mindView, playerLook, Bout.view; npcPose; the swing's machine; the gun
  (fire, recoil, reload, rounds' flight: fire/meets/land/shot lines); the
  corpses (ragdoll); blood on the bodies (paint); dm-at, poise, stance,
  heat, rest, fall, stone, wrap, put, live, swap, pull.
- Modules: wind, crouch, down, guard, mortal, cold, gun, hands, lodged,
  respawn, live, clone (step, target), sight, voxels, cut, weapons, rack,
  blood, paint, ragdoll, pieces, air, gale, water, fire, sky, belt, pain,
  target, creature, stage, growth, fall, organs, mend's page side.
