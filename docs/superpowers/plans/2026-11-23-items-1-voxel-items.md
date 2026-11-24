# Items as matter, slice 1: voxel items (plan)

Design: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`, section 4
and section 9 item 1. This slice is silent: nothing behaves differently, and
every pinned fixture and test holds.

## What is built

1. **The model file** (`game/models/items.txt`), written once by
   `game/client/tools/export-models.mjs` from the server's own `arms` rows
   (a saved `arms` frame or a running server's socket). Each weapon that can
   be an item gets `Weapons.model(row, 20, id)` exactly as the browser drew
   it, in draw order, with each voxel's part, material, zone, purpose and
   colour (the tool's header gives the rules). The fist and the
   `spear-1h` shape row get none; the gloves get an empty model.
2. **The server** (`game/src/items.rs`): the file is seed data
   (`include_str!`), parsed once. A new table `item_voxels`, keyed by (item,
   index in the model), never in `voxels`. Each row: x, y, z, material,
   purpose, zone, state (whole), mark (0), colour, and its matter: the
   parts it carries with its share, per mille, of each one's grams and
   turning resistance (each part's shares add to exactly 1000; a part with
   no voxel of its own, the kite's board, is carried by the voxels over
   it). Matter, reach, zones and solids are not read from the voxels in
   this slice: they stay the rows'.
3. **Where items are made and go**: `bodies::seed_holds` (the first spawn
   and `R`) restores every seed item's voxels (rewriting only those that
   differ); `respawn::arm` makes the clone's new items whole; every place an
   item row is removed forgets its voxels. All inside the transactions that
   already exist: no transaction is added (a strike's event id counts them).
4. **The wire**: a browser sends `items` once it has the `arms`; from then
   on its connection gets a binary frame of kind 5 per item (header as a
   snapshot's, the item id where a snapshot has its body; 14 bytes a voxel:
   x, y, z i16, material, purpose, zone, state, mark, r, g, b), each item
   sent whole again whenever its voxels change, and a `floor` text frame
   (`<body> <item>` per item lying loose) whenever it changes. Asked for, so
   the connect sequence the server tests read is unchanged.
5. **The browser**: draws every item from the server's voxels (in the hand,
   both hands, stowed, on the rack and on the floor), the one-handed spear's
   shape being the item's voxels moved along it (`Paint.shapeRows`). The
   gloves stay drawn on the hands, the rack's gloves, belt rolls and spilled
   guts keep their browser models. Weapon stains are kept per item.
   The browser's own generated models stay for what is not drawing (the
   stains' keys on body 100, an item's floor shape until its voxels come).
6. **Format** 50 → 51 (`item_voxels`); the stored arena is moved aside.

## Checks

- Rust: `items` tests (the file reads; every item weapon has a model; each
  voxel's material is its part's and its zone its row's; every part's
  shares add to 1000; edges steel, heads iron); `item_voxels` filled at
  spawn and restored by `R`; the wire's layout.
- Client: the model file equals `Weapons.model` for every row the tests
  know; Net decodes frame 5 and `floor`.
- Every pin: the full suites once at the end, swing keys, duel-sim. If a
  pin moves, stop and report.

## Steps (commits)

1. The export tool, the model file, `items.rs`, the table, the format bump.
2. Items made, restored and forgotten with their rows.
3. The wire (`items` request, frame 5, `floor`).
4. The browser: Net, drawing from the server's voxels, stains per item.
5. Load the page on a scratch server; full suites.
