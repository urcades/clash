# Items as matter, slice 2b: stone and the obsidian blade (plan)

Design: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`
sections 5 and 6 (the last call), 8's obsidian rows, 9 (2b); what 2a built
is its section 14. Out of scope: armour (slice 3).

## Stone

- **The wire line.** The browser already stops a swing at a wall or the
  floor (`swingWall`, and a live weapon's `liveWalls`). That stop now also
  sends `stone <body> <hand> <attack|-> <along_pm> <axis_cos_pm>
  <speed_mm_s> <surface>`: whose weapon, in which hand (0 left, 1 right),
  the attack it swung (`-` for a live weapon), where along the blade it met
  (0 its base, 1000 its tip), how nearly along its own axis it travelled
  (× 1000), how fast that point went into the stone (mm/s), and which
  surface (0 the floor, 1..4 the walls, as paint numbers them). Sent for
  the player and for the clone (the browser moves both), whether or not the
  swing met a body before. A swing that meets only stone needs no body.
- **The server** (`game/src/stone.rs`, one transaction per meeting): the
  body must hold an item in that hand. The force is the force model's:
  `clash::swung_by` at that point and speed (the weight behind it, the
  drive of its attack), as a clash's blow is, with no roll. The item is
  marked by 2a's rule (`damage::mark`), stone leading blunt (a flat, hard
  surface), at that place: its point on a thrust, its edge for an edged
  zone, its face otherwise; what comes off is debris (`damage::come_apart`),
  and the piece limit holds (`sever.max_pieces`).
- **Stone** is a row of the item materials (granite-like: dense, hard,
  never an edge), there for what it is; the arena itself takes no mark in
  this slice.
- **Rate**: at most `stone::PER_SECOND` lines a second per connection, as
  swaps and stances are; more are refused `stone: slow down`, labelled.

## Obsidian

- **A materials row** `obsidian`: keener than steel (`keen_pm` 1600),
  brittle (low yields: it chips at far less force), and a new materials
  column `shatter_pm`: a blunt blow on a voxel of it at that share of its
  threshold or more takes every voxel of that material in its row (the
  blade snaps across: it shatters there; 0 for every other material, so
  nothing else changes).
- **A weapon row** `obsidian`, a one-handed blade with a wooden grip and an
  obsidian blade (edged, its numbers near the broadsword's), its `light`
  and `heavy` attack rows the broadsword's (the force model derives them
  from its matter, as every blade's).
- **Its model**: a look of its own in `Weapons.model` (LOOKS), exported
  into `game/models/items.txt` the same way (the other models unchanged,
  checked by diff), so the server holds its voxels.
- **Keenness**: an obsidian edge cuts at 1600 per mille whole: it needs and
  pays × 1000 / 1600 (a whole steel blade still takes the old code path
  exactly).
- **Given from the ` menu**, in either hand of either body (`obsidian
  <body> <hand>`): a new item, what that hand held put at the feet. It does
  not join the racks, the seed items or the clone's kinds, so the loadout
  pins and the duel simulator do not move.

## Knobs and rows (new)

The `stone` and `obsidian` item material rows, the `shatter_pm` column,
the `obsidian` weapon and attack rows. Format 54.

## Checks

Focused: `wear`, `damage`, `items`, `stone`, `arms`, `tuning`, the wire's
new lines, client `item-models`, `net`, `panel`, `weapons`, swing keys.
Targets checked by tests: obsidian on a bare body removes more than steel
at the same force; obsidian on another blade chips; a hard blow on its flat
shatters it; a swing into stone marks its edge. Then the full suites,
swing keys and the duel simulator. Strike time measured if it changes.

## Steps (commits)

1. This plan.
2. The materials rows and column, the obsidian weapon and attacks, its
   look and model, keenness above 1000, shattering; format 54.
3. The ` menu's `obsidian` line.
4. The `stone` line: wire, server, browser.
5. Suites, report.
