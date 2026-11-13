# Voxel duel arena

A small tester arena for a fighting game with no health bar. One player moves around an empty room next to a clone of themselves, so movement and the feel of a fight can be judged without other systems in the way. Stage 1 built the arena, voxel bodies stored in fold3 with tissue types, and live tuning. Stage 2A added the broadsword: aimed swings that carve the clone's voxels on the server, charged attacks, a reticle drawn on the body, and a list of what the clone can no longer do. Stage 2B-1 adds what a cut leaves behind: a part cut through comes off, falls as a loose piece and can be cut again where it lies; the clone drops the sword it holds when its hand goes or its grip fails; wounds bleed as short-lived red voxels and paint the body, the floor and the walls; and a clone missing a leg kneels, sits or drags itself, while one that loses its head crumples. The clone still does not attack. The other weapons, bruising, eyes, an overhead camera, the clone fighting back and bandages come in later stages.

## Running

Clone the reference repositories first (they are git-ignored). `game/Cargo.toml` depends on `.reference/fold3` by path, so the build fails without it:

```
gh repo clone urcades/paperdoll .reference/paperdoll && git -C .reference/paperdoll checkout 6c047992c8ee364a2f3d9af789f1fdc6a0055019
gh repo clone urcades/paperdoll-viewer .reference/paperdoll-viewer && git -C .reference/paperdoll-viewer checkout 07e1b22909f0c3d3ec11780b7fc2cd987fda4570
gh repo clone flowercomputers/flowerpanel-gallery .reference/flowerpanel-gallery && git -C .reference/flowerpanel-gallery checkout 9e33554c5485129e11a49a931b77a101598ee451
gh repo clone flowercomputers/fold3 .reference/fold3 && git -C .reference/fold3 checkout 81cc0704ad7f4d69d1255e05b4145428697577b7
```

Then start the server and open the page:

```
cargo run -p duel
```

Open `http://localhost:8090`. The server listens on `127.0.0.1:$PORT` (`PORT` defaults to 8090), or on `0.0.0.0:$PORT` when `BOG_DATA_DIR` is set, as it is on a box. `GET /healthz` returns `ok`.

Each body can be exported as a paper-doll/v3 document: `/body/1.json` is the player and `/body/2.json` is the clone. To check an export, save it to a file and run `node crates/paperdoll/tests/schema.mjs <file>`. It exits 0 when the document is valid.

## Controls

- Click the page to capture the mouse. Moving the mouse then turns the view.
- `W` `A` `S` `D`: move. Double-tap a direction to dash.
- `Space`: jump.
- Left mouse (or `F`): light attack. Right mouse (or `G`): heavy attack. A click swings at once; holding the button holds the sword drawn back and charges for up to 0.9 s, and releasing strikes harder and faster. The ring on the reticle shows the charge.
- The swing depends on how you are moving at the press: standing or backing off is a diagonal slash, strafing right or left a level sweep or backhand, moving forward a straight stab, in the air a chop, just after a dash a lunge. Looking up or down aims it.
- The reticle glows on the voxels the blade will meet and is dashed when the clone is out of reach.
- `R`: restore both bodies.
- `V`: toggle first and third person.
- `` ` `` (backquote): open or close the tuning panel. Opening it releases the mouse and ignores movement keys until it is closed.

- Hold J: the clone sweeps each joint through its range, for judging the joints.

What happens to the clone:

- A part cut through comes off the body as the blade passes and falls. Whatever its hand held falls with it. A piece lying on the floor can be cut again where it lies.
- Walking into a resting piece nudges it. Pieces never block you.
- Walking into the clone is blocked: the two of you stand apart like upright cylinders. The clone turns to face you and edges away when you are close (slower the more it has lost).
- `R` also removes every piece, wound and stain, puts the swords back in both hands and stands the clone up at its starting place.

## What you can do

1. Cut the clone's forearm through: it drops, tumbles and comes to rest; the stump drips; the piece drips for a few seconds; skin near both cut ends is reddened; blood collects under the stump.
2. Do the same with a charged sweep: the forearm is flung further.
3. Cut the sword hand off, or cut the nerve above it: the sword falls separately.
4. Cut a leg below the knee: the clone goes down onto the stump and shuffles away from you. Cut a leg at the thigh: it goes down onto the other knee and a hand. Cut both: it drags itself by the arms.
5. Cut the neck part-way: it sprays without the head coming off. Cut it through with a heavy (a light blow, even fully charged, does not take the head off): the head falls (a charged heavy throws it further), the body crumples and a pool grows.
6. Cut a loose piece in two.
7. Reload the page: pieces, the dropped sword, stains, wounds, and the clone's place and posture are as they were. Blood on your own blade is not kept.
8. Walk into the clone: you do not pass through.

Section 16 of the design says what has and has not yet been seen in a real swing.

## Tuning

The panel on the right edge lists every live tuning value, one number field each. Values are stored in thousandths (for example, gravity 27500 is 27.5 blocks/s²). A change applies at once. The server refuses a value that is not a number or is outside the knob's bounds, and keeps the old value. The reset button restores every default.

The knobs added in stage 2B-1 (shown here in real units; the panel shows thousandths, so 600000 is 0.6 m/s):

- `sever.*`: how a cut-off piece starts and how many are kept.
  - `sever.fling`: how hard the blade throws a piece, 5 mm/s per unit of the momentum the blade has left when it leaves the body (a full heavy charge starts with about 1550). Default 5000 (stored), range 0 to 100000. `sever.push_mm_s`: the push away from the body that every piece gets, 600 mm/s. `sever.max_speed_mm_s`: the fastest a piece may start, 9000 mm/s.
  - `sever.max_pieces`: loose pieces and items kept, 64; past it the oldest piece at rest is removed. `sever.bridge_min`: how many structural neighbours a bone or muscle voxel needs to hold a part on, 3. `sever.crumb_max`: a freed group smaller than this many voxels is not made a piece, 6.
- `blood.*`: read by the browser, except the two limits.
  - `blood.rate`: a multiplier on how hard wounds bleed, 1.0. `blood.drip`: the drip a wound on a body falls to and keeps, 1.5 drops/s. `blood.min_rate`: the least peak rate of a fresh wound however small, 4 drops/s.
  - `blood.fade_ms`: how long a wound takes to fall toward its drip, 6000 ms. `blood.piece_dry_ms`: how long a wound on a loose piece takes to run dry, 4000 ms. `blood.max_drops`: drops in the air, 800.
  - Server-side limits: `blood.max_wounds`, wounds kept per body, 16; `blood.max_cells`, painted floor and wall cells kept, 60000 (at most 120000).
- `clone.*`, read by the browser: `clone.evade` turns the clone's turning and backing away on (1000) or off (0), and with it off the clone stands still; `clone.evade_range_mm` is how near you must come for it to back away, 1800 mm.

## Messages

Every message is one WebSocket frame. Text frames are `<name>` on the first line and the body after it, and the names are what the browser dispatches on (`game/client/net.js`). Lengths are millimetres, angles milliradians, unless the layout says otherwise (`game/src/wire.rs` has them all).

| Direction | Message | Meaning |
|---|---|---|
| server to browser | `scale` | millimetres per voxel (20) |
| server to browser | `anatomy` | the 16 parts and their joints, as JSON |
| server to browser | `tuning` | every knob, `<key> <value>` per line; sent on connect and whenever one changes |
| server to browser | `arms` | the weapons and their attacks, as JSON |
| server to browser | snapshot (binary, kind 1) | every voxel of one body; one per stored body, pieces included |
| server to browser | `pieces` | one line per loose body: id, kind (piece or item), origin, birth time, item, whether it rests, where it is, its starting velocity and the pose it was cut in; always sent on connect (bare when there are none) and again when it changes |
| server to browser | `wounds` | one line per open wound: body, number, part, cell, outward direction, size, class (drip, spurt, spray), whether it is a cut face, time; on connect and when it changes |
| server to browser | paint (binary, kind 3) | every painted body voxel and floor or wall cell with its strength; on connect only |
| server to browser | `holds` | which weapon each hand holds; on connect and when it changes |
| server to browser | `stance` | where the clone stands and its posture; on connect only |
| server to browser | `caps` | which parts work and what each body can still do; on connect and when it changes |
| server to browser | changes (binary, kind 2) | voxels of one body added, changed or removed |
| server to browser | `struck` | the reply to the sender of a strike: id, voxels removed and crushed, where it stopped, momentum, absorbed, then the ids of the pieces and items it made |
| server to browser | `error` | a refusal; one from a `strike`, `rest`, `paint` or `stance` is prefixed with that word |
| browser to server | `strike` | a swing: weapon, attack, variant, speed, charge, the blade's path, and the pose of every body it passes (a piece by its transform) |
| browser to server | `rest` | where a loose piece or item has come to rest |
| browser to server | `paint` | up to 256 painted spots; at most 20 messages a second |
| browser to server | `stance` | where the clone stands and how, once it has settled; at most 5 a second; the clone only |
| browser to server | `reset` | restore both bodies and clear everything below |
| browser to server | `set <key> <value>`, `reset-tuning` | change one knob, or restore every default |

The connect order is `scale`, `anatomy`, `tuning`, `arms`, one snapshot per body, `pieces`, `wounds`, `paint`, `holds`, `stance`, `caps`. The `pieces` frame ends the snapshots. A strike's `struck` reply goes to the browser that sent it; the other message kinds that change go to every connected browser, except `paint` and `stance`, which are sent on connect only.

## State

All stored state is a fold3 database in `data/arena` (`$BOG_DATA_DIR/arena` when `BOG_DATA_DIR` is set). The data directory is created at start. On start the server spawns the two bodies only if none are stored, and tuning overrides persist across restarts.

What is stored: the voxels of the two bodies and of every loose piece; the loose pieces and dropped items with where they rest; open wounds; paint on body voxels and on 20 mm cells of the floor and walls; which weapon each hand holds; the clone's place and posture; the last 256 strikes; and tuning overrides. Positions, velocities in flight, blood drops, the discoloured skin and the blade's own paint are not stored: they live in the browser. A restart keeps the arena exactly.

Reset (`R`) restores both bodies whole, removes every piece and item, wound and stain, gives each body its sword back, and stands the clone at its starting place. It keeps the strike log and tuning.

Run `rm -rf data/arena data/arena.format` to clear everything. Next to the store sits a marker file, `data/arena.format`, holding the format that wrote it (`FORMAT_VERSION` in `game/src/schema.rs`); the server checks it before opening the store and writes it once the store has opened. If the marker names a different format, or the store has no marker, the server opens nothing and deletes nothing: it renames the store aside to `data/arena.v<format or unknown>-<unix seconds>`, prints one line saying the saved arena was from an older version and where it was moved, and starts a fresh arena. A store another server is using (its lock held) is refused, not moved: the server says so, changes nothing and exits with status 1. The server binds its port before it touches the store, so a second server on the same port stops before reading anything. So a change to the body shape or the schema (with its `FORMAT_VERSION` bump) needs no manual step, and old arenas can be removed at leisure. The store also carries the format in a cell of its own, as a second check: if that differs from the code's while the marker matches, the server prints the error and exits with status 1, moving nothing.

## Tests

```
cargo test --workspace
node --test game/client/test/
```

Five slow checks are marked ignored. The one worth running is the severing timing, in a release build:

```
cargo test -p duel --release --lib -- --ignored apply_time --nocapture
```

The Rust tests cover the paperdoll kernel port, body generation, the database and server, and the fold3 library. The Node tests cover the client's movement, input, rig, gait, swings, cuts, reticle, voxels, panel and network code, and pieces, blood, paint, the clone and its postures. `node game/client/tools/swing-keys.mjs check` checks the keyed swing poses; its `search <variant>` mode finds new ones after a change to the body or the joint limits.

## Layout

- `crates/paperdoll/`: Rust port of the paper-doll/v3 kernel, and its tests.
- `crates/kit/`: HTTP, WebSocket and serve loop, lifted from blocks.
- `game/`: the server binary (`src/`: schema, bodies, tuning, sessions) and the browser code (`client/`, embedded at build time). `tests/` holds server tests.
- `docs/`: the design and the stage plans.
- `.reference/`: git-ignored clones of fold3, paperdoll and two other repositories.
- `data/`: git-ignored fold3 store (`data/arena`).
- `target/`: git-ignored build output.
- `.superpowers/`: git-ignored working notes for the build.

## Design

- Design: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`
- Stage 1 plan: `docs/superpowers/plans/2026-11-12-stage-1-arena-and-body.md`
- Stage 2A plan: `docs/superpowers/plans/2026-11-12-stage-2a-first-cut.md` (what changed while building it is in section 15 of the design)
- Stage 2B-1 design: `docs/superpowers/specs/2026-11-12-stage-2b1-severing-design.md`
- Stage 2B-1 plan: `docs/superpowers/plans/2026-11-12-stage-2b1-severing.md` (what changed while building it is in section 16 of the design)
