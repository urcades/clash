# The performance pass

Written 2026-12-10. Approved by the owner 2026-12-10: "I approve, resets are fine."

## 1. What the owner asked for

"I want to work through all of the performance optimizations that you
mentioned earlier. And I mean all of them ... in one single pass, address every
single one of the major performance issues that you noted." After this pass:
bringing more of the game into Fold3.

## 2. The rule for the whole pass

Nothing a player sees or feels changes. The same blow does the same damage,
the same body looks the same, and the bots fight by the same rules as a
player. Each slice proves this with a same-input comparison (old code against
new: strike results, pixels, frames sent) and with the pinned fixtures, which
must pass unchanged. No fixture is re-recorded. If one turns out to record only
how things are stored, not what happens, the builder stops and asks.

`.reference/fold3` is not changed. Where the store's limits are the cost (one
writer, no range delete), the fix is in how the game uses it, and the finding
goes to the owner as a note.

## 3. Today, measured

- A death holds the store's one writer about 0.5 s (about 6,700 voxel rows
  copied to the corpse, then about 6,700 deleted, each delete one lookup and
  its indexes), and sends about 130 KB to each connected page.
- Each spawn writes about 6,700 identical voxel rows.
- Each strike places every voxel of the target body while holding the writer.
- Several checks read every item in the arena: armour restock 4 times a second
  per connection, each strike, each death. Items grow with corpses now.
- Each connection re-reads and re-formats the same frames on every commit (17
  or more forwarders per connection).
- The bots' helper runs the page's whole drawing and cosmetic work for no
  screen: about 40 % of a core and 500 MB for five bots.
- A body's colour change (pallor, cold, bands) rebuilds its whole mesh, about
  10 ms; so does a wound that changes a few dozen voxels.

## 4. The slices, safest first

1. **Bots without a screen.** The bots' page runs with a headless flag: no
   drawing, no mesh building for looks, no blood, paint, debris, sound or
   panel. It keeps everything the hit-finding and the lines it sends need. The
   stub that answers every call with new objects returns one cached stub.
   Check: the lines a bot sends for the same fight are the same with and
   without the flag. Target: about a third of the CPU, half the memory
   (guess).
2. **Colour on the graphics card.** Pallor, cold and bands become per-body
   values the shader mixes in, not colours baked into the mesh. Check: the
   same frame is the same pixels. Target: no rebuilds for colour.
3. **Each update built once.** One broadcaster per table builds each frame or
   change once per commit and hands the same bytes to every connection. The
   wire format is unchanged. Check: each page receives byte-for-byte the same
   frames in a scripted match. Target: about a fifth of the server's commit
   work with six players (guess).
4. **Items found by holder.** A store view of items by who or what holds them
   replaces the full scans; armour restock runs once per server, not per
   connection. Format bump (see 5).
5. **Wounds rebuild only the parts they touch.** The mesh is cached per part;
   a wound rebuilds its parts and the joints beside them. Check: the same
   wounded body is the same pixels and the same hit map. Target: about 10 ms
   to 1-2 ms per wound (guess).
6. **A strike reads only the parts it can reach.** Each part keeps a bounding
   sphere; the server reads only the parts the blade's swept path meets, and
   the page's preview culls the same way. Check: the same strikes give the same
   results, through the strike and clash fixtures and a recorded set of real
   blows. Target: about a third of the writer's time per strike (guess).
7. **A body as a template plus its changes.** A fresh body's voxels are not
   stored: they come from its kind and build. The store keeps only the voxels
   that differ (cut, bruised, burnt, scarred, lost). The views count from the
   template's totals minus the changes. A corpse takes over the dead body's
   changes under its own id by a handful of writes, and the page is told
   "body A's voxels are now body B's" instead of being sent them again. This
   covers the corpse copy (survey item 1) and the spawn writes (item 2).
   Target: a spawn and a death down to a handful of writes; most of the 0.5 s
   and the 130 KB go (guess). The largest and riskiest slice, built last.

## 5. What it costs the owner

- **Format bumps** (slices 4 and 7): a bump moves the stored arenas aside, so
  runs in progress, corpses and floors on 8095 and the live site start fresh.
  The two are made one bump if slice 4 is held until slice 7. The owner: resets are fine, so each slice is deployed when built.
- The CLAUDE.md rule that one transaction is one strike holds.

## 6. How it is built and judged

Each slice on `claude/perf`, measured before and after on the same scripted
case (the deathmatch with six fighters and 50 corpses at night in snow, a
death, a spawn, a strike, a full match of bots), merged and deployed as its own
generation. Focused tests per slice; the full suites before each merge.

## 7. Not in this pass

Changes to Fold3 itself (a range delete, a re-key of a row range, more than one
writer): noted for the owner. Moving the deathmatch's match into the store and
judging falls on the server: the next design, after this pass.

## 8. As built

### As built (slice 1)

Bots without a screen. No knob, no rule, no server change, no format change.

- **The flag.** `bots.mjs` sets `window.duelHeadless` (unless
  `BOTS_SCREEN=1`); `main.js` reads it only on the host:
  `HEADLESS = HOST && !!window.duelHeadless`. A browser's page never has it.
- **What the headless host skips:** the renderer (`{ failed: true }`, so
  every `Render.*` returns at once; `Render.dropBody` now checks `failed`
  too); `showBody` and `showModel` (the model uploads: weapons, items, rack,
  stands, anvil); `Voxels.exposed` for bodies and the armour shell
  (`dressSet`); the blown bits (`Debris.frame`); the flames' shapes and smoke
  (`fireFrame` returns after `FireLight.gather`); the snow caps; the view,
  `Render.draw`, the HUD and the drops and snow on the view. Of what the
  draw call was given it still works out what more than the drawing reads:
  `gridFrame` (waterFrame's), the flames' light (warmth and sight read it),
  `airFrame` (sight reads it), then `readoutFrame`.
- **Kept on purpose:** blood and paint. The host's drops land as `paint`
  (stored, sent to a page when it loads, so after every respawn) and as
  `snowblood` (adds to the shared snow). The players' pages paint the same
  drops, so skipping the host's would leave about half the stains with one
  player. Left for the owner. It is now the largest cosmetic cost left
  (`bloodFrame` about 15 % of the helper's samples, mostly `Blood.hitter`'s
  body grids). Sound was already silent on the host (`Sound.ready()` false).
- **Which voxels show**, for paint (`Paint.shape` needs each voxel's
  instance): `Voxels.shownIndex(set, origins)`, exposed's own groups, grid
  and open-face test with no shading; clears `dirty` and throws where
  exposed throws. Test: `game/client/test/headless.test.mjs` (the same as
  `instanceMap(set, exposed)` on the clone, whole and wounded, with origins
  and without).
- **The stand-in** for WebGL, canvas and audio is one cached Proxy answering
  with itself (`BOTS_HOLE=fresh`: the old one, a new pair at every touch).
- **The helper's minute line** now also says its frames, CPU a frame and
  memory: `bots: 981 frames in the minute, 30.1 ms of CPU a frame, 475 MB`.
- **Recording and replay** (for this and later slices):
  `BOTS_RECORD=<file>` in the server's environment makes the helper write
  each frame's time, each message and each fetch answer. 
  `node game/client/tools/bots-replay.mjs <file> [--headless 0|1] [--hole
  fresh|cached] [--game <game.js>] [--frames N]` plays the page again on
  the recorded clock (timers on it; each place drawing a random number, by
  its callers' names, its own seeded stream) and prints every line sent.
  Note: in a replay the clock does not move inside a frame, so the way map
  (`Nav.grow`'s time budget) is built whole in the first frame.
- **Checked: the same lines.** A recording of the match (night, steady
  snow, 25 corpses laid, five bots, a stand-in human standing still; 3130
  frames, two deaths and respawns, strikes, live contacts, throws, shots,
  wraps, falls) played three ways: the old page (origin/main's game.js and
  the old stand-in), the new page with the flag off, the new page headless.
  All three sent the same 19,530 lines, byte for byte (dm-at, poise, paint,
  warm, stance, rest, live, heat, strike, stone, fall, wrap, throw, shot,
  ...). A shorter one (277 frames, 2,289 lines) the same. The headless page
  drew from 47 random streams to the others' 50: the three it skips are
  looks.
- **Measured.** The replay (same input, CPU time): 151 s → 100 s (−34 %),
  peak memory 1.10 GB → 0.70 GB (−36 %). Live, the match as above with 50
  corpses, this Mac shared with other builders (load 5-16), two minutes
  each: the old helper 74 % of a core and 872 MB (median); the new one with
  the screen and old stand-in (`BOTS_SCREEN=1 BOTS_HOLE=fresh`) 54 %, 791 MB,
  39.5 ms of CPU a frame at 850 frames a minute; headless 58 %, 564 MB, 34.4
  ms a frame at 892 frames a minute (an earlier pair, 25 corpses: 43.4 → 30.1
  ms). The live numbers move with the fight and the load; the replay is the
  fair one. The helper is held to about 15 frames a second by its own work
  (a frame's CPU plus the 33 ms wait), not 30.
- **What is left** in the headless helper (its samples, busy time): the
  bots' minds and poses, the place's ground queries, the way map while it
  is built (the first half-minute), and blood (above).
- **A player's page** never takes the path: checked in the match (draws,
  no console errors, five others seen) and in the duel (New Game, Man,
  Fighter, Start, the ring, rung 1, the clone's blow lands).
  Screenshots `perf1-match-player-page.jpg`, `perf1-duel-ring.jpg`.
- **After rebasing on slices 2 and 3:** `Render.dropBody` returns on a
  failed renderer before it drops the body's look; slice 2's
  `Render.setLook` already did. The headless build passes exposed nothing
  (shownIndex as before), so slice 2's look code changes nothing there.
  The same recording replayed again: main's page (slices 2 and 3, old
  stand-in), the rebased page with the flag off, and headless all sent the
  same 19,530 lines, and the same lines as before the rebase. CPU 132 s →
  85 s (−36 %), peak memory 0.97 GB → 0.72 GB (−25 %). Checked again: the
  match page and the duel (screenshots `perf1-rebased-*.jpg`).

### As built (slice 2)

Colour on the graphics card. A body's pallor, cold and bands are no longer
baked into its mesh: a change of look rebuilds and uploads nothing.

- **What a skin instance carries** (`Voxels.exposed`, new outputs `pre` and
  `codes`): for each voxel the look touches (skin or a cap, no model colour),
  its colour just before the look (after tone, scar and gloves; float, exact)
  and a code byte: 1 (skin) | bruise level << 1 | sore level << 3 | op << 5
  (1 crushed, 2 charred, 3 over crushed tissue). `colors` is unchanged and is
  the colour with no look, so a body with no look draws exactly as before.
  `Voxels.SHADE` exports the tables the shader needs.
- **The shader** (`render.js`, `SKIN_GLSL`, in `VOXEL_VS` and `BATCH_VS`):
  for a skin instance of a body with a look, the colour is worked out again
  as `exposed` and `Paint.tint` do it (pale, cold by `COLD_PART`, the first
  band within a row, bruise, sore, rounding, crushed/charred/over, then the
  paint), rounded where they round. Every other instance uses `aColor`.
- **Instance layout**: a body's buffer is 32 bytes a voxel (was 18): code
  and paint at 18n (2n), the pre-look colour as floats at 20n (12n); a batch's
  34 (was 20): pre-look at 20n, code and paint at 32n. Attributes 12 (`aPre`)
  and 13 (`aShade`). `Render.tintBody`'s changes may carry `paint` (level |
  look << 2), written beside the code; main.js's `tintBody` sends it.
- **API for later slices**: `Render.setLook(r, id, { pale, cold, bands })`
  (null: none); `Render.MAX_BANDS` (15). Alone: uniforms `uLook` and
  `uBands[15]`, set per body only when the look differs from the last body's.
  Batched: the batch's look texture is now RGBA32F, `LOOK_TEXELS` (16) a
  body: texel 0 (snow cap or apart, pale, cold, band count), then a texel a
  band (part, row, stained); sent again only when a body's look changes.
  `dropBody` forgets the look.
- **main.js**: `lookNow(id)` gives a fighter's look and notes it as shown. A
  body with only `set.look` gets `Render.setLook` that frame (no rebuild, no
  one-a-frame throttle); a rebuilt body gets its look after `showBody`. A body
  with more than 15 bands has its look baked, as before (`lookBaked`), and is
  rebuilt for a look change as before. Test aid, not a knob: `duelLooks(bake)`
  (true: every look baked and rebuilt the old way, for same-frame checks and
  before/after counts) returning `{ builds, lookBuilds, looks, baked }`.
- **Checked, same frame, old code against new**: a harness page loads the
  parent commit's `voxels.js` and `render.js` beside the new ones, two
  canvases, the clone fixture with cuts, crushed, charred, bruised, scarred
  and over-crushed skin, painted on some bodies; pale, cold, banded and
  combined bodies, alone and batched (`still`), shadowing each other; near,
  far and from the shadow side; day, dusk and night. 12 cases: 0 pixels of
  307,200 differ in 10, 1 pixel at 1/255 in 2. A look changed after the
  batches were made (one alone, one batched): 0, 1, 0, 0 pixels. Control:
  the new code with its looks dropped differs in 106,356 pixels. Shadow
  passes: the vertex positions are untouched; checked by bodies shading
  each other in every case. Screenshot `perf2-old-vs-new.jpg` (scratchpad).
  Tests: `skin-look.test.mjs` (the shader's arithmetic in float32 against
  `exposed` baking: 0 of 83,760 skin colours differ, with paint levels and
  looks; the upload layout); `bruise.test.mjs`'s layout length updated.
- **Measured** (deathmatch, DM_AIDS=1, six fighters, 25 laid corpses, night
  snow, the Browser pane shown; 3 × 10 s windows each, alternating
  `duelLooks(true)` and `false`): builds 9.8/s before, 9.4/s after; of
  them for a look alone 0.10/s before, 0 after (0.23 looks/s sent as
  uniforms instead); a build costs about 8 ms. Script time a frame: median
  4.6 / 4.7 ms, mean 10.9 / 12.5, p95 41 / 47 (within the noise of where the
  bots are; the pane's fps 30 / 28). So in this case the look was a small
  share: most of the 10 builds a second are bodies whose voxels changed
  (wounds, corpses, items), the target of slice 5. The look's rebuilds grow
  as the fighters chill and bleed (a step of cold or pallor each): each now
  costs a uniform instead of about 8 ms.
- **Not checked**: the measurement over a long cold match (the page reloads
  when the player is killed and respawned, so windows were short; the pane
  closed twice during longer runs); another GPU; more than 15 bands in play
  (the bake path is the old code).

### As built (slice 3)

Each update built once. `game/src/feeds.rs` (new) holds one hub per store
(a duel arena, or the match's store); `session.rs` lost its per-page
forwarders (`forward_frame`, `forward_pieces`, `forward_items`, the voxel,
fire, grid, tuning and caps threads, the `Wake` trait).

- **What a hub runs.** One thread per frame kind and store: the voxel
  changes (each commit, as before, encoded once), `pieces~` (the delta made
  once for every page sent the same last set), the 18 whole text frames
  (holds, rack, blocks, water, float, weather, mech, breaks, eyes, death,
  figures, kind, blood, organs, pain, wounds, tuning, caps), the items
  (each round's reads, `floor`, `worn` and the stand pieces made new, kept in
  an `ItemsMemo` and shared), and two clock threads: the fire's step with the
  stands' refill (`armour::restock`), and the grid's step. Each frame is
  read and formatted once, encoded once (`kit::ws::Prepared`, compressed
  once for the pages that agreed to it) and the same bytes queued on each
  page's outbox.
- **What stays per page.** Nothing a frame says depends on which body a
  page plays; only what it was last sent does. So each listener keeps its
  own last frame (text), last set (pieces), its `items`/`all` flags, its
  stand pieces sent and last floor, its grid generation, seq, sums and
  `gridt` count. A frame goes to a page only when it differs from that
  page's last, as before.
- **Joining.** `feeds::join` puts a page in every feed before its connect
  snapshot is read (`db.snapshot()`, its epoch); the `Conn::start_*` calls,
  where the old forwarders were spawned, start it from that epoch: a page is
  sent what is built from a commit newer than its snapshot (whatever came
  while it waited goes at its start), never an older one. A hub's threads
  hold the store weakly (so an idle arena still closes) and stop when its
  last page goes (`Conn` dropped); the next page makes a new one.
- **Fire, grid, refill once per store** (were once per page; all three
  were already timed by the clock, so a second page's call did nothing).
  The fire and grid steps run only while a page is on the store, as before.
  Restock is still a full item scan 4 times a second, now per store; slice
  4 replaces the scan.
- **Wire unchanged.** No knob, line, frame or format change.
- **APIs for later slices.** `feeds::join(db, out, want, all) -> Conn`;
  `Conn::start_voxels/start_pieces/start_text(Text::*)/start_items/
  start_fire/start_grid`; a new forwarded frame is one `Feed::new(what,
  read, whole)` line and one `.run(subscriptions)` line in `Hub::open`, plus
  a `Text` variant.
- **Same input, old against new.** A temporary build ran the old per-page
  forwarders beside the feeds on every connection, into capture outboxes
  (same commits, same connect snapshot), in the scripted match (port 8099,
  `DM_AIDS=1`, standing scripted pages plus the bots to six fighters, 50
  corpses, night snow). Run 1, 4 connections; run 2, 3 connections with a
  death and a respawn. Byte-identical per connection: voxel changes, holds,
  rack, blocks, float, weather, breaks, death, figures, kind, blood, caps,
  wounds, tuning, gridc, gridh, the whole grid, and in run 2 the items
  (2,799 `worn`, 11,577 item voxel frames, 226 `floor`). What differed was
  only when commits were grouped: `pieces~` deltas (the old threads grouped
  them differently on each of their own pages: 245 to 259 frames on four
  pages of one match; the feeds 261 on each; the set the page ends holding
  is the same on every page), in run 1 one items round that the old caught
  between a bot leaving and its stand pieces being made again (16 empty
  sends the new did not make; the end state the same), and the frames that
  carry milliseconds from now (pain, organs, eyes, water, mech, fire,
  `gridt`), equal with the numbers masked or by their last state.
  The capture build and its comparer are not kept (a copy of the old
  forwarders); `feeds::tests` keeps a test of the join and start rule
  (each page the same bytes, only what is newer than its snapshot, the hub
  gone with its last page).
- **Measured** (the scripted match: 3 standing scripted pages and the
  bots' host, six fighters, 50 corpses, night snow; release; server CPU by
  `ps` over a 40 s window after the corpses were laid; two pairs, run
  alternately): before 6.4 s and 4.0 s, after 1.9 s and 1.2 s (about 16 %
  and 10 % of a core down to 5 % and 3 %). A `sample` profile of the before
  runs put the per-page forwarders at about 85 % of the server's busy time
  there (the float, holds and other whole frames, items with their stand
  pieces, the fire step's restock, the grid step, each times four pages).
  Over whole 150 s matches the CPU moved little and by chance (17-19 %
  before, 19-24 % after): laying the 50 corpses and the fights themselves
  (which differ run to run) are most of it there.
- **Duel checked:** the ring without `DUEL_PLACE`, New Game, Man, Fighter,
  the clone's blows land; the match page loads in the hall.
- **Left:** the connect snapshot (every body's voxels, each page's own) is
  still read per page; `dm.rs`'s poses frame was already built once.

### As built (slice 4)

Items found by holder. A store view of every item by what holds it
replaces the reads of every item on the hot paths. Format bump 98 (and
`SCHEMA_VERSION` 27): the stored arenas move aside.

- **The view** (`schema.rs`): `held_by: GroupView<Holder, ItemId>`, defined
  from `items` by `holder_of(&row.at)`. `Holder` is `Body(b)` (held, worn,
  stowed, belt, back, hung, carried, armour, its own stand, lodged in it),
  `Item(i)` (in its pack or quiver, with its bow, in its board), `Rack(p)`,
  `Floor(piece)`, `Air` (flying), `Room` (stuck). Its keys sort as the
  enum (fold3 encodes the variant tag first), so the rack places are one
  range.
- **APIs** (`items.rs`): `held(r, holder)`, the items a holder holds as `r`
  has them, in id order; `held_now(tx, holder)`, the same with this
  transaction's writes, of the items there were as it began: exactly the
  old rule ("the committed ids, each read again with this transaction's
  writes"), from the view as the transaction has it (fold3 runs the graph
  over the writes so far). `top_id` reads the last id below the stand's
  instead of all of them.
- **Replaced** (each kept its filter, so the same items in the same order):
  `armour::restock` (twice a run; now the player's and the clone's items),
  `armour::worn`, `stand_of`; `fighters::unmake` (the body's items, then
  what is inside them); `respawn::drop_belongings`; `strike::place_armour`
  (each placed body's); `bodies::item_at` (every lying, hung, stowed, rack
  and pack lookup), `rack_taken`; `gear::hung_of`, `packed`;
  `bandage::belt_of`/`pouches_of`; `lodged::worn_on`; `stomp::foot_name`;
  `cold::keep_pm`; `fall::mass_g`, `armour_g`; `water`'s density;
  `shot::bow_worn`, `quiver`, `carried`, `lodged_in`, `land_flying`;
  `gun::rounds`; `session::rack_frame`.
- **Left as full reads**: the whole frames (`holds_frame`, `floor_frame`,
  `stand_pieces`, `shot::arrows`), which list every body's items anyway and
  are built once per store (slice 3); `R`'s reset; the lab's remake.
  `armour::refill` and `restock` still find the next free stand id by
  trying ids up from `STAND_FIRST` (past the corpses' stand-born armour).
- **Same input, old against new** (`samecheck.rs`): a scripted run (suits,
  three extra fighters, corpses by the `corpses` aid's own `strew`, a take
  from the other's stand, restocks, four strikes on armoured bodies, a
  deathmatch death, the duel's death and respawn, eight pickups of the
  dropped gear, a pack worn, hang, stow, draw, unhang, a rack take, pack and
  unpack, a second death, a removal). After each of its 33 steps a digest
  of 31 tables and views (items, item voxels, holds, pieces, bodies, voxels,
  wounds, caps, intact, ...), the item frames (holds, rack, floor, caps,
  stand pieces, arrows, every `worn`), every body's lookups and every
  transaction lookup (worn, hung, stowed, on the back, each loose item, each
  rack place, each pack). Recorded on the old code, then run on the new:
  the same 33 lines. Kept tests: `held_by_is_every_item_by_its_holder` (the
  view against a full read after each step of the run) and
  `held_now_is_the_committed_items_read_again` (items moved in, moved out,
  made and removed in one transaction). The strike and clash fixtures pass
  unchanged.
- **Measured** (`samecheck_times`, release, store on disk, 50 kitted
  corpses by `strew`, best of three; the writer's hold is the step's
  transaction):

  | | before | after |
  |---|---|---|
  | restock, nothing due (4 a second per store) | 0.105 ms | 0.013 ms |
  | a strike (four, on armoured bodies) | 2.3-3.9 ms | 2.0-3.4 ms |
  | a deathmatch death (`lay_in`) | 436-446 ms | 5.4 ms |
  | the duel's death and respawn | 12.4 ms | 7.7 ms |
  | 50 corpses laid by the aid | 26.7 s | 5.0 s |
  | a pickup, hang, stow, rack take | 0.1-0.5 ms | 0.0-0.1 ms |
  | an extra fighter added / removed | 4-11 / 91 ms | 4-11 / 112 ms |

  The item reads themselves were small (about 0.05 ms each with 50
  corpses, 1,600 items). The death's fall is fold3's, found here: the old
  `lay_in` ran the graph once at commit over the corpse's 6,700 copied
  voxels and the body's 6,700 removed ones together (about 430 ms); now
  `armour::to_corpse`'s `held_now` runs it after the copy, and the commit
  runs it over the removals: about 5 ms, the same rows and views (checked
  above). A note for the owner and fold3, and for slice 7.
- **Not checked**: the hold times on the running server with bots
  fighting (measured in-process on the aid's function); restock's
  write when it hangs a piece (rare).

### As built (slice 5)

A wound works out again only the voxels near it. Finer than "the parts it
touches": the memo is per voxel, the reach in cells.

- **The memo** (`voxels.js`): `Voxels.exposed(set, origins, skin, wear,
  look, cache)`, `cache` from `Voxels.cache()`. Each voxel object keeps its
  record (under a Symbol, tied to the memo): the voxel as it was (place,
  tissue, state, mark, rgb) and what it was found to be: hidden, shown or a
  cap, and its shade (normal, ao, over crushed tissue, what its tone reads
  of the grid: `geo`, cells filled round it, the bone under it). On a build
  each voxel is compared with its record by value (a voxel replaced, or
  armour colouring it in place, is a change; a set sent anew has no
  records); the changes are gathered in boxes, and every voxel within
  `MEMO_REACH` (4: a cap looks 3 cells for an open one, open is 1 more) of a
  box is worked out again; the rest keep their shade object as it was. Sore
  red, bones and blend weights, colours and codes are worked out for every
  voxel each time (cheap), and the tone from the look (its `geo` read once,
  kept), so a new look, a break's skin or a joint's blend breadth never
  widens the reach. The whole body is worked out when the memo is new, the
  origins change, or more than `MEMO_MOST` (a quarter) of the voxels
  changed. Bodies only: no origins (models) or a flush shell (`under`)
  ignore it.
- **exposed's `instance`** (with origins): per voxel of the set, in its
  order, its instance (−1 not on the surface). main.js's `instanceMap`
  returns it (same array as before, tested).
- **main.js** (small): each body's set keeps its memo (`set.memo`) and its
  shell's (`set.shellMemo`); a set sent anew starts a new one. A `figures`
  frame marks a body dirty only when `Voxels.look` of its figures differs
  from its last build (`shadeBuilt`): before, every frame (about 1 a
  second in the match) rebuilt all six fighters with nothing changed. A
  `breaks` frame marks dirty only a body whose fully broken segments
  changed. A shell that is the same object, with the same skin, not flush
  and drawn, is neither shaded nor uploaded again (`shellsKept`). A body's
  `Paint.shape` is made when paint first reads it (a getter), not each build.
- **Dressing** (`dressing.js`, new, in `FILES`): `Dressing.dress(memo, set,
  items)` gives what `dressSet` gave (the body's voxels coloured, the shell
  voxel for voxel and in order), kept with the set (`set.dressing`). The
  set's change log (`set.log`, kept by `Voxels.put`/`remove` once Dressing
  starts it) says which keys moved; only armour cells on them or one or two
  cells off along an axis are looked at again. The shell is made again only
  if a cell changed between on the body, beside it and hidden; a new shell
  keeps the last one's voxel objects where nothing changed, so the shell's
  memo reworks only what moved. Whole when what it wears changes or the set
  is new. `Dressing.check` recomputes it plainly (the live check).
- **Test aid** (not a knob): `duelMesh(whole, check)`. `whole`: no memo and
  every body rebuilt for each figures frame, as before. `check`: every memo
  build also worked out whole and compared array for array (`checked`,
  `differ`). Returns builds, ms, longest, `again`/`againMs` (sets built
  before: wounds, armour, looks), `exposedMs`, `shellMs`, figures and breaks
  frames, and the memos' sums (`builds, full, changed, redone, still, why`).
- **Checked, same output**: `mesh-memo.test.mjs`: the clone through cuts, a
  deep cut, crushes with dents, burns, bruises, scars, a wound grown back,
  armour on and off, a sever, a break's skin, a crush of many, new tones
  and a body made anew; 60 steps of random small edits anywhere; 40 steps
  of edits 3-4 cells from a joint's cap. Every field and the instance map
  equal, element for element. With `OLD_VOXELS=<origin/main's voxels.js>`
  the same checks against the code before the slice: all equal.
  `dressing.test.mjs`: 40 wound steps under armour put on, changed and
  taken off, and a body sent anew, against `dressSet` as it is: the same
  colours and shell (a control with the 2-cell reach cut short fails). In
  the match (`duelMesh(false, true)`, which also checks the dressing): 210
  and 141 checks (bodies, shells, dressings; wounds, armour, corpses), 0
  differ.
- **Checked, same frame, old code against new**: a harness page (two
  canvases, the same render.js) draws the clone in a chest plate, arm
  guards and later a helm, after 30 wounds (cuts, crushes, char, bruises,
  scars) with armour put on and off between them: on the left the code
  before the slice (`exposed` whole, `dressSet`), on the right the memo and
  Dressing built after every wound. Front, side, back and far, day and
  dusk: 0 of 307,200 pixels differ in all 8. Control: 40 more chest voxels
  cut on the right: 1,552 differ; put back: 0. Screenshot
  `perf5-armoured-old-vs-new.jpg` (scratchpad).
- **The ring**: rung 1, the clone armed. The test strike (H: the clone's
  blade through the player's hand) landed with the check on: 24 voxels
  changed, 80 worked out again, 0 differ. Screenshot `perf5-ring-blow.jpg`.
- **Measured** (deathmatch, DM_AIDS=1, five bots and the player, 25 laid
  corpses, night, snow, the pane hidden; 6 + 6 alternating 10 s windows of
  `duelMesh(true)` / `duelMesh(false)`): builds 2.1/s before, 0.95/s after;
  a build 10.7 ms before, 4.3 after (its exposed 7.4 → 2.9, its shell 1.6 →
  0.14); builds' time 22 ms a second before, 4.1 after. (The first pass of
  the slice: 9.8 → 5.9 ms a build.) One wound, node, the clone: exposed
  8-12 ms whole, 2.5-4 with the memo (the machine loaded).
- **Left**: the 1-2 ms target is not met: about 4 ms a build. Most of what
  is left is work over every voxel each build: the grid, the blend weights'
  walk, the comparison with the records, the output arrays (exposed), and
  the upload. A worker was not built: the hit map and the body's instances
  are read the same frame (a frame's delay changes what a blow hits), and
  4 ms at under 1 build a second is 0.4% of a second. Splitting the grid
  per part, or keeping the weights, would be next.
- **Not checked**: a blow struck by the player's own swing in the ring (the
  clone backs off; the test strike was used); another GPU; a flush shell
  (an automaton) in play.

### The pass ends (2026-12-10)

The owner stopped the pass after slice 5 ("Stop here"). Slices 1 to 5 are
live (generations 57 to 61).

- **Slice 6** (a strike reads only the parts it can reach) was built and
  proven identical: 22,335 strikes in the suite and 591 in a live match gave
  the same results, reading 43 % fewer voxels. But the writer's time per
  strike did not change (about 3 ms either way; the commit and the wounds
  are most of it), so it was not merged. It is kept on `claude/perf-6`
  (501d63c, f34c2c5).
- **Slice 7** (a body as a template plus its changes) was not built. Slice 4
  already took a deathmatch death from about 440 ms to about 5 ms. What it
  would still save, the store's size and the dead body's voxels resent to
  every page (about 130 KB), goes to the Fold3 design that comes next.

### After the benchmark

A before/after benchmark of the pass (897f847 against main, the hall
deathmatch, six fighters, 50 corpses, night heavy snow) found three things.
Looked into on `claude/perf-fixes`, port 8097, the same scripted setup
(`DM_AIDS=1`, the panel's night, heavy snow, 2 × "lay 25 corpses").

- **The whole grid sent again and again (before and after the pass).**
  Two causes, both older than the pass.
  - *Twice on every connect.* The grid feed (`feeds.rs`, before it the
    per-page forwarder) read `generation != last || sync.swap(false)`: a
    new page's first tick took the generation and left its connect's ask
    standing, so the next tick sent the whole grid again (2-10 MB a page,
    every connect, every death's reload). Now both are read: one grid a
    connect.
  - *A storm after a stall.* The page's grid worker steps on its own clock,
    `LAG` (3) steps behind the server's. A change that comes for a step it
    already passed makes it ask for the whole grid. It passed them when the
    page's thread stalled (a reload's bodies, reading a whole grid: the
    changes the socket brought waited on the stalled thread while the
    worker stepped on) and when the server fell behind its own clock (a
    loaded machine: changes made at the server's next step, which the page
    had already reached). Each whole grid read stalled the page again: a
    grid every second or two. Checked: a page stalled 400 ms every 3 s
    asked 8 times in 20 s (late changes seen in the worker's messages).
    Two fixes in the page, nothing on the wire:
    `grid-worker.js` steps no further than `HEARD_MS` (`LAG` steps) past
    the page's last message (each message carries the page's time, `at`):
    a page heard from every frame steps exactly as before; a stalled one
    holds its grid until it has passed on what came. And `Grid.change`: a
    late change still asks for the whole grid, and the page keeps that many
    steps further behind (`behind`, at most 60), easing back a step each 20
    steps with none late; a page whose changes all come in time keeps `LAG`.
    What a player can see of it: after a late change (where the whole grid
    was loaded again anyway) the water and snow run a few steps (50 ms
    each) later than before, for a few seconds.
    Tests: `grid-worker.test.mjs` (the worker's own code with a test clock:
    heard from, the same steps as before; stalled 400 ms, a change from
    the stall in time, where the old worker stepped to 125 past it at 123;
    a late change and the page held back, then eased).
  - *Measured, same page, same stall* (400 ms every 3 s for 24 s, the hall
    at night in heavy snow with the 50 corpses, grid about 2 MB; the
    machine loaded, so the numbers are rough): main 5 whole grids asked, 6
    changes seen late; the worker fix alone 0 and 0 (87 changes passed on);
    both fixes 2 and 0 (asked on a sum, a guess: a change late by the
    worker's clock that the page's count, by its last report, missed).
    Laying the 50 corpses (the server and page both busy): with the worker
    fix alone 14 whole grids in 45 s (254 late changes); with both 1. A
    reload: main 2 grids at connect (and 2 more on a reconnect 38 s later);
    the fix 1, then only changes (40 s and 18 s watched).
- **Bytes per minute (not reproduced).** One pair on this machine, the
    same setup, 90 s each, after the corpses settled: before 2.79 MB/min to
    the page and 2.61 to the bots' host on the wire; main 2.51 and 2.52. By
    kind (the page's frames, uncompressed, per minute): the same mix both
    times (tuning about 1.1 MB, poses 0.85 MB, voxel changes 0.45-0.55 MB,
    the grid's changes 0.08-0.26 MB, wounds, floor); what differs is the
    fighting (wounds, voxel changes) and the snow (grid changes). The feeds
    send nothing twice: the same frames, each once per change. A guess for
    the benchmark's 25 %: the runs' fights, and the whole grid sent twice
    on each death's reload (above). The tuning frame (13 KB) goes on every
    commit to `tuning`, about 85 a minute, because each body's figures are
    kept there; it was so before the pass ("as it always was") and the page
    applies every value it carries, so it was left (a side note: sending it
    only when it differs would save most of it, but a value the page changed
    on its own would then stand until the next change).
- **Slower frames (cause not found; one guess fixed).** The frame A/B
  could not be done: the Browser pane was hidden, closed or the window
  behind others for most of this work, its frames throttled to 0.4-2 a
  second; the one run of toggled windows (base, looks baked, whole
  meshes, no batches; 8 s each) swung from 13 to 38 frames a second within
  one mode and was thrown away. What was measured:
  - *The GPU, same frame, old and new renderer:* a page running main's
    client with the pass's parent render.js loaded beside it (its own
    canvas, every Render call made to both, looks baked): 0 of 3,431,232
    pixels differ; the draw with a `readPixels` wait, 12-15 alternating
    times each, at four headings in the hall with the corpses: 10.4-21.4 ms
    new, 9.7-23.4 old, the same within the noise. So slice 2's shader is
    not it.
  - *The page's own work a frame* (requestAnimationFrame callbacks, main):
    median 5 ms, p95 10, p99 21: most 33 ms frames were not script.
  - *The heap (a guess, fixed):* slice 5's memo keeps a record per voxel
    on every body, corpses too. In node, 56 clone bodies built with their
    memos hold 216 MB against 73 without, and a full collection takes 17-28
    ms against 4-5 (`--expose-gc`, five each). A full collection on a frame
    is a missed refresh. So a body not rebuilt for `MEMO_IDLE_MS` (10 s, a
    constant, not a knob: what a body looks like does not depend on it)
    lets its memos go (`Voxels.forget`: the records taken off its voxels);
    its next build, if any, is worked out whole (the same arrays, as
    `exposed` without a memo). The same 56: 92 MB, 7.6-10.6 ms. In the
    match, 39 memos let go within 40 s of laying the corpses. Test:
    `mesh-memo.test.mjs` `a_memo_let_go_holds_nothing_and_builds_the_body_whole`.
    `duelMesh()` counts `forgot`. Whether this is what made the 33 ms
    frames is not shown.
- **An emptied body threw (slice 5, found here).** `surface` cleared
  `memo.map`, which a memo has not got: a body built from its memo with no
  voxels left (a fighter's body as its voxels go to its corpse) threw
  ("body N: Cannot read properties of undefined (reading 'clear')" in the
  console) and kept its last mesh until it was dropped. Now it lets the
  memo go (`Voxels.forget`) and is drawn as without one. Test:
  `an_emptied_body_built_from_its_memo_is_drawn_as_without_one` (fails on
  main's voxels.js).
- **Checked:** the client suite (the seven failures known before, and the
  blood timing test once under load, alone it passes); `cargo test -p
  duel` (the arms frame known before; `a_stopped_blow_reports_what_the_
  guard_took` failed once under load, alone it passes); the duel (New
  Game, Naked, the ring, the clone fighting); the deathmatch with the
  corpses laid, a reload and a stall, by the page's own frames counted
  above.
- **Not checked:** frame times with the pane shown (see above); bytes
  again after the fixes; another machine; the live site.

### As built (the bots' cost)

The helper ran the page in a `vm` context of its own. There every read of a
global name (`Math`, `Nav`, `Place`, `Voxels`, every `window.X` module) goes
through the context's C++ interceptor: 50 to 200 times slower than in
node's own context (a loop of `Math.floor` and a module call: node 26 6 ms
against 1412 ms; node 20 12 against 354). The page's modules are
`window.X = (() => ...)()` and call each other by name, so this was most of
the helper's cost. No knob, no rule, no server change.

- **The change** (`bots.mjs`): the stand-ins (document, canvas, socket,
  fetch, storage, the frame shim, ...) are put on node's own global and the
  same script runs there (`vm.runInThisContext`). `BOTS_VM=1`: its own
  context, as before. `bots-replay.mjs --context this|own` plays either way.
- **Same lines.** The 1,104-frame recording (five bots and a standing
  human, two minutes) replayed both ways sent the same 7,343 lines (node 26)
  and the same 7,177 (node 20; another V8 rounds differently).
- **Measured.** Replay CPU, own → this: node 26 42.4 → 12.8 s, node 22
  43.5 → 14.1 s, node 20 (Debian 13's, in the image) 65.6 → 27.7 s.
  Live on this Mac (match, five bots, a standing human; frames a minute,
  CPU a frame): node 26 922-938 at 34 ms → 1491-1552 at 5-8 ms; node 26 on
  the efficiency cores (`taskpolicy -b`) 234-266 at 180-188 ms → 737-807 at
  37-51 ms; node 20 in Linux held to half a CPU 597 at 49 ms → 776-795 at
  34-35 ms (bound by the half CPU); node 20 unheld (new) 1110 at 26 ms.
  The way map (`Nav.grow`) took 40-70 s, 2.5 min slowed, about 100 s at
  half a CPU; now under 20 s, 40 s and 30 s.
- **Not changed, found on the way:** `Nav.grow` reads the clock every 32
  columns; in phase 2 (links) 32 columns were 25 ms (old context, fast
  machine) to 250 ms (slowed) against its 3 ms budget, for every frame
  until the map is done, and the helper builds it anew at every start.
