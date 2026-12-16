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
- `bots-replay.mjs --dump <file>` and `replay --dump <file>` (to come in
  Rust): each bot's state after each frame, one JSON line a frame, to find
  the first frame and field where the port parts from the page.
- Wind (`page/wind.rs`), Place's plan and build (`page/place.rs`: the
  recorded match's place builds to the server's count and digest).
- net.js's decoding (`net.rs`, `json.rs` for JSON.parse with JavaScript's
  key order): every message of the recorded Shellshock match decodes, and
  the same ones fail as in net.js (`bin/decode.rs`).

- Move (`page/movement.rs`: Move.C and applyTuning, burden, dash rule,
  friction, grip, shoves, part/heft), Clone (`page/clone.rs`: step,
  approach, dash, stance line/report/restore, legs, posture), Target
  (`page/target.rs`), Place's segment and ray.
- The roster (`page/npc.rs`, `page/world.rs`: makeNpc so far as ported,
  addNpc, dropNpc, the place/blocks/tuning/snapshot/dm/dm-back/dm-respawn/
  dm-bots/fighter/stance/caps/death handlers, chooseFoes): the bots and
  their foes match the page frame for frame until the bots first move.

## How the minds are called natively

Core's `ffi.rs` is wasm only (handles are 32-bit pointers; callbacks are
the page's imports), so the host calls the minds directly: `page/think.rs`
(to come) mirrors ffi.rs's `front_run`/`back_run` and each `*_run`, with
the host's own Kit, Trials and World. Keep the two in step. The arguments
are built as the page's modules' `args()` build them, as `Val` records,
so a frame's think arguments can be compared with the page's as JSON.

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

## The page's frame, mapped (main.js `frameOnce`, 11405-12997)

The host runs the whole page frame with a ghost player (PLAYER = GHOST, 7)
whose own lines `Dm.hostLine` drops. What matters for the bots, in order:

- 11406-11412: burdenMemo cleared, Nav.grow (NAV_MS 3), fallingFrame
  (pieces falling), mechFrame, frameMs, flailClock, blowsDue, Hits.due,
  shellHideDue.
- 11413-11512: the ghost player's posture, Down, Crouch, Move.advance,
  placeShove, **solidBodies** (all bodies: matters), landed/sendWet/
  sendHeat/tellPoise for PLAYER (dropped by hostLine, but they draw rng
  and touch shared state: check).
- 11513-11725: overhead, panel, keys (R, eye, test, take, sheathe, grip,
  doll queue, loadout), the player's swing machine, guard, wind: input
  only, nothing for the ghost (no keys).
- 11726-12076: `npcThink` (a closure, run per bot by `drive(n, npcThink)`
  with the bot swapped in as `cb` and its foe as the player: asFoe).
- 12077-12080: chooseFoes, each bot driven, corpsesFrame, dmFrame
  (dm-at, 30 a second on a fixed 33 ms beat).
- 12082-12139: the ring/respawn (not in the match), pulse, models,
  sweepSets.
- 12140-12315: `origins` (the rig: posing each body), 12316-12760 the
  bodies posed (npcPose for each bot), bowPose.
- 12761-12892: atFrame, layersFrame, trackHeld, cutFrame, liveFrame,
  stuckFrame, aimFrame, aimEase, paintFrame.
- 12893-12996: view, screen, noises heard (Noise.live), flails
  (chainFrame, flailBlows), weather frames (gale, fog, rain, snow, cold,
  daylight), the draw (HEADLESS: skipped), readout, HUD.
