# Voxel duel arena

A small tester arena for a fighting game with no health bar. One player moves around an empty room next to an idle clone of themselves, so movement and the feel of a fight can be judged without other systems in the way. Stage 1 built the arena, voxel bodies stored in fold3 with tissue types, and live tuning. Stage 2A adds the broadsword: aimed swings that carve the clone's voxels on the server, charged attacks, a reticle drawn on the body, and a list of what the clone can no longer do. Severing, other weapons, the clone fighting back and bleeding come in later stages.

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

## Tuning

The panel on the right edge lists every live tuning value, one number field each. Values are stored in thousandths (for example, gravity 27500 is 27.5 blocks/s²). A change applies at once. The server refuses a value that is not a number or is outside the knob's bounds, and keeps the old value. The reset button restores every default.

## State

All stored state is a fold3 database in `data/arena` (`$BOG_DATA_DIR/arena` when `BOG_DATA_DIR` is set). The data directory is created at start. On start the server spawns the two bodies only if none are stored, and tuning overrides persist across restarts.

Run `rm -rf data/arena data/arena.format` to clear everything. Next to the store sits a marker file, `data/arena.format`, holding the format that wrote it (`FORMAT_VERSION` in `game/src/schema.rs`); the server checks it before opening the store and writes it once the store has opened. If the marker names a different format, or the store has no marker, the server opens nothing and deletes nothing: it renames the store aside to `data/arena.v<format or unknown>-<unix seconds>`, prints one line saying the saved arena was from an older version and where it was moved, and starts a fresh arena. A store another server is using (its lock held) is refused, not moved: the server says so, changes nothing and exits with status 1. The server binds its port before it touches the store, so a second server on the same port stops before reading anything. So a change to the body shape or the schema (with its `FORMAT_VERSION` bump) needs no manual step, and old arenas can be removed at leisure. The store also carries the format in a cell of its own, as a second check: if that differs from the code's while the marker matches, the server prints the error and exits with status 1, moving nothing.

## Tests

```
cargo test --workspace
node --test game/client/test/
```

The Rust tests cover the paperdoll kernel port, body generation, the database and server, and the fold3 library. The Node tests cover the client's movement, input, rig, gait, swings, cuts, reticle, voxels, panel and network code. `node game/client/tools/swing-keys.mjs check` checks the keyed swing poses; its `search <variant>` mode finds new ones after a change to the body or the joint limits.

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
