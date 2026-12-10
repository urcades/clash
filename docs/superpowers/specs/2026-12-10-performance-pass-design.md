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
