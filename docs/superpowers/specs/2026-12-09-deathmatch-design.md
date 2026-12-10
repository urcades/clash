# Deathmatch

Written 2026-12-09 from a design conversation with the owner. **(owner)**
marks the owner's answers; **(guess)** marks the designer's choices, for the
owner to check. The model is Blocks, Clash's predecessor
(`flowerpanel-gallery/demos/blocks`; live at flowergallery.fly.dev/blocks),
adapted to Clash's bodies and mechanics.

## 1. What the owner asked for

"A true multiplayer mode for CLASH, basically deathmatch in Blocks style,
with a dedicated arena/level, with the same mechanics around bots for
whenever only one or two humans join the game. (bots should fill in
available player slots)". (owner, 2026-12-09)

## 2. The owner's answers

| # | Question | Answer |
|---|---|---|
| 1 | Beside the duel or instead | **(owner)** A mode beside it. The duel and the ladder stay as they are; both share bodies, kits and combat. |
| 2 | Bodies in a match | **(owner)** Six, bots filling every place a human does not. A knob. |
| 3 | The arena | **(owner)** After Blocks' brutalist hall, but redesigned from the ground up for Clash (falls, spikes, weather, water, snow, wind): grand but sized for melee, open to the sky, an open-air brutalist walkway arena inside a large spiked moat. The layout of section 5 was agreed as the starting point. |
| 4 | Finding a match | **(owner)** One shared public match: "Deathmatch" on the title always joins the one running match. |
| 5 | After a death | **(owner)** Respawn in your chosen kit. |
| 6 | Growth | **(owner)** Resets each death: growth works as a streak. |
| 7 | A match | **(owner)** 10 minutes or 15 kills, then a 20 s scoreboard, then a fresh arena. |
| 8 | Who decides what | **(owner)** Blocks' model (section 7). |
| 9 | The dead | **(owner)** Every corpse stays all match. |
| 10 | What is shown | **(owner)** A scoreboard on a held key and a line in the log when someone dies. |
| 11 | How it reaches the owner | **(owner)** Each slice deployed live behind the Deathmatch button (from the slice that makes it playable). |

## 3. Joining and leaving

- The CLASH title gets a second button, **Deathmatch**, beside New Game.
  It leads through the same body and class screens, then a name line
  (typed once, kept in the browser; a short random name if left empty)
  **(guess)**, then into the match.
- A human takes a bot's place: the bot leaves at its next death or at once
  if it is out of the fight **(guess)**. With six humans in, a seventh is
  told the match is full and offered to watch **(guess)**.
- Leaving: your body stays for a few seconds, then falls where it stands
  (a corpse like any other; no kill credited), and a bot takes the place
  **(guess)**. Coming back in the same match keeps your kills and deaths
  (the browser's id, as Blocks' cookie).

## 4. The match

- **Length**: `dm.match_s` 600 or `dm.kills` 15, whichever first.
- **Kill credit**: the last body to hurt the dead within `dm.credit_s`
  (5 s) **(guess)**: a shove into the moat, a fall, a bleed-out or a cut
  artery all count. A death with no one to credit counts for nobody and
  costs nothing.
- **Respawn**: after `dm.respawn_s` (4 s) **(guess)**, in your kit, the
  slight body you chose, at a spawn chosen away from recent fighting and
  out of sight of the living (Blocks' rule). No spawn protection beyond
  that **(guess: Clash fights are slow to kill)**.
- **Growth** resets each death; healing works as in the duel within a life.
- **End**: 20 s on the scoreboard (kills, deaths, longest life, the most
  grown) **(guess: the last two)**. Then the arena is made fresh: corpses,
  pieces, blood, marks and lying items cleared; racks refilled; the weather
  and hour drawn again (the run draw of the weather project); everyone
  respawns.
- **Shown**: a scoreboard while a key is held (**guess: O**: names, kills,
  deaths, the clock, nothing about wounds) and a log line for each death
  ("Bot 3 was killed by Ana", "Ana fell into the moat"). No health, no hit
  indicators, as everywhere in Clash.

## 5. The arena

A new plan, `game/models/hall.txt`, designed for Clash. Every number moves
after the owner walks it.

- **The island**: about 48 m of stone, in a **moat** 6 m wide and 4 m deep
  with spikes on its floor. Rain runs off into the moat, which fills
  slowly and hides the spikes under water. No way out: the island is the
  arena.
- **The court**: a sunken floor about 36 m square, stepped down toward its
  middle like the ring's, so heavy rain pools there and snow drifts into
  the corners.
- **The columns**: eight concrete columns, about 3 m square and 12 m
  tall, in a ring round the court's middle; they carry the walkways and
  give cover.
- **The low walkway**: 4 m up, 3 m wide, round the court's edge. Its
  parapet has gaps on the court side (a 4 m drop that hurts); it is open to
  the moat in places (a shove there ends on the spikes).
- **The high bridges**: two, 8 m up, 2 m wide, no parapet, across the
  court between the columns; the wind is strongest there.
- **Stairs**: a broad stair from the court to the low walkway on one side;
  narrow stairs inside two columns up to the bridges.
- **Racks**: four in alcoves under the low walkway, one a side; a prized
  rack of great weapons where the bridges meet.
- **Light**: torches on the columns, braziers in the court; between them
  the night is dark.
- **Spawns**: about twelve, over all three levels.
- Concrete reads as the ring's stone (a new pale `concrete` matter row
  **(guess)**).

## 6. Bots

- Bots fill the match to six. They are today's clone: the same mind,
  movement, swing, contact and weather mind (the 1:1 rule), run on the
  server side (section 7), each with a kit drawn at random from the five
  and the slight body **(guess)**, named "Bot 1".."Bot 5".
- **More than one foe**: the mind gains a choice of target: the nearest
  it can see, held for a while; one that just hurt it is preferred; it
  does not pile onto a body two others are already fighting (Blocks'
  `CROWD` idea) **(guess)**. Bots fight each other as readily as humans.
- The ladder's temperament, the weather mind and the hazards' mind keep
  working; the duel simulator gains a free-for-all row to tune it.

## 7. Who decides what (Blocks' model)

- **Each browser moves only its own body.** The server checks every
  reported move is possible (speed, walls, falls), as Blocks'
  `Relay::plausible`; one that is not is pulled back.
- **The server sends every body's position and pose to every page**
  about 30 times a second (Blocks: a compact binary pose, sent more often
  for bodies near you). Others are drawn a little behind real time so
  they move smoothly.
- **Blows**: your page finds the contact against what it sees, as today;
  the server checks it against where the target was a moment ago, allowing
  for your lag (capped), then judges the damage. Damage, deaths, holds and
  kill credit stay the server's.
- **Falls and the moat** are judged by the server from the positions it
  is sent, not reported by a page.
- **Bots** run in a helper process beside the server (node, loading the
  same client files the duel simulator loads), speaking the same lines a
  page speaks. They live in no player's browser, so the match goes on
  whoever leaves.
- **What has to change underneath**: the server and the page today know
  exactly two bodies (body 1 and 2, about 170 named variables in
  `main.js`, the protocol's checks, the racks, respawn and the ladder);
  each browser has its own arena; nothing sends positions back. Bodies
  become a list on both sides; the duel keeps working as the list's
  two-body case.
- The deathmatch store is one shared arena on the server; the duel's
  per-browser arenas are untouched.

## 8. The dead

Every corpse stays all match **(owner)**. A body at rest must cost almost
nothing: a settled corpse is drawn as one still mesh and leaves the
physics; its blood joins the grid as now. Target: 60 fps on the owner's
machine with six fighting and 50 corpses lying, in weather. If that
cannot be met, the builder says so before cutting anything.

## 9. How it is built and judged

Slices on a branch; from slice 3, each merged and deployed live behind the
Deathmatch button on the owner's word **(owner)**.

1. **The arena**, walkable in today's duel (a place you can choose, or a
   test aid), to judge its size and drops.
2. **Many bodies** inside the server and the page, still one browser: the
   duel unchanged; a test aid adds bodies.
3. **A shared world**: the deathmatch store, the Deathmatch button, two
   browsers see each other move and fight; positions sent to all;
   blows checked with lag.
4. **Bots on the server**, filling to six; the mind's target choice.
5. **The match**: kills and credit, respawn in kit, the scoreboard and
   kill line, the end and the fresh arena.
6. **Many corpses made cheap**, and the frame-rate target.

Tests stay minimal, as for weather; a few server rules (kill credit, the
move check, the lag check) earn tests because they are costly to get
wrong.

### As built (slice 1)

The hall, walkable in today's duel with `DUEL_PLACE=hall` (the ring stays
the default). Its plan is `game/models/hall.txt`, written in the field's
plan lines; its header gives every number.

- **The place choice:** `place::PLACES` is now `field`, `ring`, `hall`;
  `place::is_hall()` is new; `is_ring()` is unchanged. The hall's store is
  `{data}/arenas-hall` (main.rs already names it from the place). In the
  hall the server behaves as in the field: no ladder, no bell, the clone
  respawns with a drawn loadout and fights from its mark.
- **Firearms:** `gun::seed` hangs no guns in the hall (`is_hall`). Bows,
  crossbows, knives and javelins stay on the racks.
- **The numbers used:** island 48 m square; moat 6 m wide, floor 4 m
  down, iron spikes 100 mm square and 300 tall every 300 mm, then a 1 m
  rim to the field's edge at 31 m. Court 36 m, 250 mm under the deck,
  then three 50 mm steps to -400 in the middle (catch to the middle). A
  2.5 m terrace round it. Low walkway 3.5 m wide (2.9 m between
  parapets), top 4 m up, on piers; 1 m parapets with three 3 m gaps a
  side on the court side and two 4 m openings a side on the moat side
  (8 m onto the spikes). Galleries under it, 3 m deep, 3.7 m high: the
  south and north alcoves hold the duel's two racks (`rack` z -23.5 m),
  the west and east ones the armour stands. Eight columns 12 m tall about
  11 m from the middle: six 3 m square; the west and east ones 4.6 m
  square (not 3 m) because the switchback stair inside needs 300 mm treads
  and 800 mm landings for a body's 0.8 m hull. Two bridges 2 m wide, top
  at 8 m (8.4 m over the court's middle), crossing at the middle; the z
  bridge's ends are blind. Broad stair 4 m wide, sixteen 270 mm steps, on
  the east. Fourteen torches (`lamp-*`: eight columns, six alcoves) and
  four lit braziers. Concrete is a new `concrete` material (pale, the flag
  pattern, cast-panel blocks) with a matter row that marks but never goes.
- **For later slices:** `anchor spawn-1` .. `spawn-12` (four on the
  court's outer step, two on the terrace, four on the walkway, two on the
  bridges; each facing the middle; yaw as a body's) and `anchor
  great-rack` where the bridges cross. Spawns are anchors, not a new line,
  so neither parser changed. A test: `the_hall_builds_with_its_levels_and_spawns`.
- **Falls, walked in the page (fighter's kit unless named):** 4 m off the
  walkway onto the terrace: down, both feet wounded and bleeding, a boot
  knocked off. 8.4 m off a bridge: down, both feet deep wounds; not near
  death (the fall rules' knobs, not the plan's). 8 m into the moat in
  plate: feet only (the points missed or the boots took them); naked: legs
  deep wounds, arteries cut, bled out about a minute later. Spikes at 400
  mm with 50 mm points (the first try) missed the feet: changed to the
  numbers above.
- **Left:** the east and west racks and the great-weapon rack (the rack
  layout knows two walls); the moat filling until it hides the spikes
  (rain gathers in a pool per side, the grid's pool cap holds it shallow);
  the wind strongest on the bridges (wind is one value for the place);
  `?place=hall` per page: the plan is one global `OnceLock` read by about
  70 `place::get()` callers, so a place per arena means passing the arena's
  plan through all of them (slice 3's shared store will need that anyway).

### As built (slice 2)

Many bodies in one browser; the duel is unchanged (checked: New Game, kit,
ring, the clone fights and the ladder report shows).

- **Server.** Bodies 1 to `MAX_FIGHTERS` (6) are accepted wherever 1 and 2
  were; the extras (3 to 6) have their own rates. New lines: `fighter` (a
  test aid: a slight body, a random kit held, at a free hall `spawn-N`
  anchor or near the clone's; the reply is `fighter` then `<id> x y z yaw`),
  `fighter-off <id>` (it goes whole, items too) and `corpse <id> <pose>`
  (a dead extra is laid down as a corpse body, its rolls on the floor, its
  id free again; it is not remade). Warm lines carry up to six bodies. R
  takes the extras off. `game/src/fighters.rs` holds it; two tests.
- **Page.** Each non-player fighter is an npc record (`makeNpc(id)`) in
  `npcs`; `cb` is the one being driven, the clone by default, so every
  clone rule reads as before. `drive(n, fn)` runs the per-frame think and
  pose for each npc with the clone's full wiring. Extras target the player
  only. `addNpc` / `dropNpc` keep the per-body maps; `npcLine` turns the
  mind modules' body-2 lines to the npc's id; `bodyIds()` and `fighters()`
  list everyone. Draw ids for an extra's items: `7000000 + 8 × id + 0..3`.
- **Panel.** "add a fighter" and "remove extra fighters" in the test-aid
  row. No new knobs.
- **Cost.** Player plus five npcs: about 5.7 ms of script a frame (median,
  8.8 ms at p90), measured with the pane hidden (frames driven by a timer).

Left for later: the player is not blocked by extras' bodies; rain soak,
Dress, the rack, Growth and the readout are the clone's only; paint does
not move to an extra's corpse; extras' blows may hit each other (there is
no rule against it); `duel-sim` keeps its own copy of the wiring (it loads
the modules, not `main.js`), so it is not shared this slice.

### As built (slice 3)

A shared world: one match in the hall, up to six pages. The duel is
unchanged (checked: New Game, Fighter, the ring, rung 1, the clone fights).

- **One store.** `place.rs` keeps the place per thread: `place::Here::set(i)`
  sets it until dropped, `place::spawn` starts a thread in the caller's
  place, and `place::get()` builds one plan per place. The duel's threads
  keep the chosen place (`DUEL_PLACE`); the match's threads run in the hall.
  The match is its own store at `{data}/deathmatch` (`dm::Match::open`),
  beside the per-browser arenas.
- **Joining.** `GET /dm/join?who&name&body&form&kit` gives `joined` then
  `<id> x y z yaw` (mm, mrad), or 503 with `dm full: ...` or a reason. Ids 1 to 6; a returning `who` gets its living body back. The
  socket is `/ws?dm=<who>`; a socket with no seat is told `dm: join the
  match first` and the page reloads (so joins again). Every page is told
  `dm` then `<id> <name>` lines. A body whose page has gone for
  `dm.leave_ms` (30 s before its first socket) is laid down as a corpse and
  its id freed (`fighters::lay_in` / `fighters::make_in`).
- **Moves.** Each page sends `dm-at <42 ints>` (the pose wire) about 30
  times a second for its own body only. `dm::plausible` checks speed
  (`dm.move_mm_s` x dt + `dm.slack_mm`); refused, the page is told
  `dm-back` then `x y z` and put there. Lines acting for another body are
  refused; duel-only lines (reset, choose, kit, spawn, the fighter aids,
  the ladder's lines, blood moves) are refused.
- **Poses out.** Binary frame kind 7 (`dm::poses_frame`): every 33 ms,
  each body's id, server time and pose. Pages draw the others as puppets
  `dm.interp_ms` behind, interpolated (`Dm.at`), in slice 2's `npcs`.
- **Lag.** `dm-ping` / `dm-pong` measure each page's round trip. A strike
  is checked with `dm::was_near` against the target's recent positions
  rewound by interp + rtt, capped at `dm.rewind_ms`; far off, it is refused.
  Damage is judged as in the duel.
- **Death.** A corpse as in the duel; the page shows its report; R reloads,
  and the join remakes the body in the same kit at a free spawn.
- **Knobs** (5, after `place.rise_mm_s`): `dm.leave_ms` 5000,
  `dm.rewind_ms` 450, `dm.interp_ms` 100, `dm.move_mm_s` 14000,
  `dm.slack_mm` 1500.
- **Page.** `game/client/dm.js` (`window.Dm`: `wanted`, `boot`, `joinUrl`,
  `wsUrl`, `decode`, `at`, `mine`, `load`/`save`, `randomName`). `main.js`
  is now `duelMain(DM)`; `PLAYER` is the seat's id, the clone is off,
  `net.send` rewrites the modules' body-1 lines to the seat's id
  (`Dm.mine`). The chooser has a Deathmatch button (or D) and a name line.
- **Tests.** `dm.rs`: a move too fast is refused; a blow finds its target
  only where it was within the lag; the poses frame carries each body.

Left for later: falls and the moat are still the page's report (own body
only, since other bodies' lines are refused), not judged from positions;
names are not drawn over bodies; a ranger has no quiver; weapon meeting
weapon against a puppet is not found; the clone record stays idle in the
page; Bo's armour did not show on his corpse in one check (not looked into).

### As built (slice 5)

The match, for humans (bots, slice 4, come as more seats on the same
lines). The duel is unchanged (checked: New Game, Fighter, the ring, rung 1,
the clone's test blow lands).

- **Kill credit** (`dm::credit`, tested): the last other fighter to hurt
  the dead (its `harms` rows) within `dm.credit_s` of the death; a
  killing blow's striker always; for a death its wounds ran to (bled out,
  lungs, the cord) with no one in the time, the worst wound's maker or the
  last to hurt it in its life. A fall, the moat or drowning with no one's
  blow in the time counts for nobody and costs only the death.
- **The referee** (`Match::referee`, each 33 ms beat on the match's thread)
  reads each seated body's death row, credits it, sends the line, and
  respawns it `dm.respawn_s` later. Scores are kept by `who` (a browser
  that leaves and comes back keeps them for the match): kills, deaths,
  longest life, most grown (the sum of the life's growth tallies at death,
  ppm). Growth now counts in the match (`body.1.chosen` is set in its store).
- **Respawn**: the corpse laid where its page last put it, a fresh body in
  the chosen build and kit, at the safest `spawn-N` (`spawn_scores`,
  `pick_spawn`, after Blocks' `spawns::pick`: the living near it and in
  sight of it, a voxel walk, deaths of the last 20 s near it; never within
  2 m of a body; drawn among the safest few). The page is told
  `dm-respawn` and loads again (the join finds its body). R does nothing in
  the match; the death screen says "back in a moment". A page whose body was
  made anew is not heard until it loads (`Match::stale`).
- **The end**: `dm.match_s` or `dm.kills`; then `dm.end_s` of the final
  board; then `fresh_in`: `bodies::reset_in` (R's reset, now callable inside
  a transaction: corpses, pieces, paint, the grid, fire, water, racks
  seeded, the weather and hour drawn again by `weather::new_run`), every
  seat's body made anew at a safe spawn, scores at zero, every page
  `dm-respawn`. The match also begins fresh when the server starts.
- **Lines out**: `dm-board` (`<play|end> <left_ms> <goal>` then `<kills>
  <deaths> <longest_ms> <grown_ppm> <seated> <name>` per browser, once a
  second and at each change), `dm-log` (a line: "Ana was killed by Bo",
  "Ana was sent into the moat by Bo", "Ana fell into the moat", "Ana bled
  out", "The match is over: Bo wins"), `dm-respawn`. A page that comes is
  sent the board and the last 8 s of lines.
- **Page**: the board while **I** is held (O is taken: hold to wrap a
  wound), and all through the end; names, kills, deaths, the clock; at the
  end also the longest life and how much each grew. Death lines go in the
  seen log. `Dm.boardLines` formats it.
- **Knobs** (5): `dm.match_s` 600, `dm.kills` 15, `dm.credit_s` 5,
  `dm.respawn_s` 4, `dm.end_s` 20.
- **A database finding** (fold3, not changed): a body laid down and made
  anew on the same id in ONE transaction kept the old body's harm in its
  views (caps and intact counts: a new body that could not stand, lungs at
  half). In two transactions it is whole. `fighters::lay_and_make` does it
  in two (test `a_body_laid_down_and_made_anew_is_whole`); slice 3's join
  had it in one. The fresh arena makes its bodies after the reset's
  transaction for the same reason.

Left: a page loads again on each respawn (a few seconds of loading; an
in-page respawn would need a player-only reset in main.js); the death
screen names no killer ("a mace"); scores are kept in memory, not stored
(a server restart starts a new match).

### As built (slice 4)

- Bots are played by one node process beside the server (`game/src/bots.rs`,
  `game/client/tools/bots.mjs`). It fetches `/game.js` and runs the page itself
  (main.js and all) headless in a `vm` context with stub DOM, WebGL and audio,
  at `/?dm&host=<key>`. The server starts it when a human is in, stops it when
  none is, and starts it again (5 s apart at most) if it dies. Node comes from
  `$CLASH_NODE` or `node`; below 22 it gets `--experimental-websocket`. If node
  will not run, the log says "dm: NO BOTS" once and the match plays without
  them. The Dockerfile's run stage now installs Debian 13's nodejs (20.x): the
  live image had no node.
- The host page is one seat, `/ws?dm=bots&key=<key>` (the key is random each
  run), and plays every bot body. Its own player is a ghost (body 7) in a
  field corner, not solid, never sent. Each bot is a slice-2 npc that is not a
  puppet: driven by the clone's own mind, walk, swing and contact. While one
  is driven, the player's bindings point at its foe, so the mind reads its foe
  as "the player". Its lines are the page's, with the body first:
  `dm-at <body> <pose>` each 33 ms; strikes and live lines name the bot as
  attacker. The server checks each against `Seat::plays` (the host plays bots
  only). New lines: `dm-bots <ids>` (which bodies the host plays),
  `dm-back`/`dm-respawn` carry the body to the host.
- Seats: `want = 6 − humans − humans waiting`, at most 5. A joining human with
  no free body waits ("dm wait", the page retries) while a bot leaves: at once
  if dead or out of the fight (no harm given or taken within `dm.credit_s`),
  else at its next death. A bot takes the highest free body and the lowest
  free name, "Bot 1" to "Bot 5", and draws the slight body (man or woman) and
  one of the five kits each life. Bots score, die, are credited and respawn by
  the humans' code.
- The choice of foe is `game/client/target.js` (Target), called only on the
  host, so the duel's clone is untouched: one that hurt it within
  `clone.target_hurt_ms` (3 s), else the held one within
  `clone.target_hold_ms` (4 s), else the nearest seen body that fewer than
  `clone.target_crowd` (2) others are fighting, else the nearest seen, else
  the nearest. Seen: a ray from eye to chest through the place. Bots and
  humans are alike to it. 3 knobs (635).
- duel-sim's last row: six modelled minds in the hall (Target for the foe,
  Nav for the way, blows and wounds modelled). 40 s: about 8 kills from the
  spawns, the first at about 8 s; a body fought by 2+ about 1-2% of the time,
  barely changed by the crowd rule (the minds spread out on their own).
- Cost: the helper with five bots uses about 40% of a core and 500 MB on this
  Mac (more in its first half-minute, while it builds its way map).
- Not done: the host still runs the page's cosmetic frames (blood, weather);
  a rare `dm-at` with a non-finite lift is dropped (a bot's pose blending as it
  dies); the brief window before `dm-bots` arrives logs "not yours".
- Fix-ups (2026-12-10), the lines the server refused from the host:
  - `warm`: the page sent a row for every body it knew, each with the facts
    of the npc driven last (`cb`). On the host that included the ghost
    (body 7: "7 is not a fighter", or seven rows: "a warm line is ...").
    Now each npc's own place and pose, and rows only for the bodies the
    page plays (`coldPlays`: all in the duel; the player's in the match;
    the host's bots). A player's page also sent its puppets' rows (the
    server dropped them); now only its own.
  - The non-finite lift: a body with no voxels left (its corpse has them)
    had an empty hull, whose lowest point is at infinity. `Motion.hull`
    is now null for it, so the joints stand in, as before voxels come.
  - Live speeds of 250+ m/s: the tracker kept last frame's blade against
    the last foe; when the foe changed, the gap between the two foes was
    read as the weapon's travel. `Live.relative`/`keep` now take the other
    body's id and give nothing across a change; a tracker is dropped when
    its body is put somewhere (reborn, a `stance` frame, `dm-back`).
  - Posture refusals after a respawn ("limp reaches nothing", "limp swings
    only the ground blow", "limp wraps nothing"): the host's connection
    kept the dead body's lying posture until the new one's stance changed.
    `botAnew` now says the stance at once, as a loading page does.
  - `wrap` right after `wrap-done` ("no roll on the belt", "no wound it can
    wrap"): Mend now waits 400 ms after a wrap, as the player's `Belt.frame`.
  - A bow piece with no item lying as it (an orphan in the server's store;
    where it comes from is not found) drew a bot back every second.
    `floorItems()` now lists only pieces the `floor` frame has an item for,
    as the doll already did; the player's E no longer offers it either.
  - Seen, not fixed: a bot's spear swung one-handed refused ("the spear is
    held in one hand", with the page's "Attack.wield ... two-handed row"
    warning); a limp bot's ragdoll once fell through the floor (its stance
    then refused as beyond 100 m).
  - `wrap-done` refused ("or a blow ended it"): the server ends a wrap when
    the wrapper strikes (`bandage::interrupt`), and a bot's held weapon
    still made live contacts while it wrapped. A live blow sent now ends
    the wrap on the page too: the npc's Mend sees it as a blow (`struckAt`),
    the player's wrap is started again.
  - "slow down" on `wrap-stop` and the like: wraps, picks, pulls, fetches,
    straps, belts, hangs, packs, gear, suits, dons, obsidian and light all
    counted against the connection's one swap rate (4 a second), shared by
    the host's five bots. They now go through `session::allow`, as swaps,
    falls, stances and grips already did: bodies 1 and 2 share the old
    limit, each extra fighter has its own.
  - Left as they are: a paint "slow down" burst (seen once, 35 at once as
    a new match began: the host sent 7 a second, the server, held up,
    read a backlog together; a player's page gets the same after a stall);
    a crawl or limp refused
    in the 250 ms before a posture change is said (the player has the same
    210 ms window); "flinched", "again too soon", "retching", "clashed"
    (the server judging).

### As built (slice 6)

Many corpses made cheap. Measured first, on the page (6 fighting, in the
match, the pane hidden: real animation frames ran but at 10-60 fps, set by
the pane and the GPU, not the page's script).

- **What a corpse cost.** The server: nothing per beat (kind 7 carries the
  seated bodies only; the referee reads only seats' deaths). The page: a
  resting corpse already skipped the ragdoll's step and its voxels' placing;
  what it still cost each frame was its bones worked out, its snow print
  worked out, the sound pass's water test, and its draw: one call in the
  view, one in each shadow cascade, every frame, off the screen too. The
  bigger cost turned out to be **what lies round it**: each death drops its
  kit (weapons, shield, rolls), about 4.5 items a corpse, each drawn and
  shadowed every frame. 56 corpses and 252 items: about 960 draw calls, the
  script's median 13-16 ms a frame, the GPU's 66-75 ms (timer query).
- **Frozen** (`Pieces.settled`): a piece (a corpse, a part, a lying item)
  asleep `rag.freeze_ms` (new knob, 2000; 0 never) is frozen: drawn with the
  bones it froze in (none worked out again), `still` on its drawn record;
  its snow print made once; skipped by the sound pass's water test. The
  renderer draws the frozen into the kept shadow atlas with the place (all
  cascades drawn again when one freezes, thaws or goes, and as before when
  the light or the eye moves), not into the live one each frame, and does not
  draw one outside the view (its placed bounds, `b.bound`). Anything that
  wakes it thaws it: a blow (`Pieces.blow`), a walker's push (`nudge`: kept,
  so walking into corpses is as before), new voxels (a cut, fire), a hand
  taking an item; it freezes again `rag.freeze_ms` after it sleeps. A frozen
  corpse is struck, cut and landed on as before (its placed voxels stay).
  The end of the match clears them as before (checked: 0 pieces after).
- **After** (same 56 corpses, `rag.freeze_ms` 0 against 2000 in turn): about
  580 draw calls, the script's median 4.5-5.3 ms, the GPU's 29-48 ms. With
  none lying: 3.5-4.5 ms, about 400 calls, GPU 12-20 ms. So 50 corpses now
  cost about 1 ms of script; **60 fps is not met in the pane** with six
  fighting in weather: the GPU (the voxel cubes of what is in view, the
  flames' shadows at night, rain or snow) and the living bodies' mesh
  rebuilds (about 10 ms each, 0.2-0.5 a frame while they fight: a wound,
  pallor, cold or a band redraws a whole body) cost more than the dead.
  Nothing was cut.
- **Not done:** one merged mesh for all the frozen (the voxel program skins
  by a 26-bone uniform, one body a call; a static batch needs its own
  programs for the view and both shadow passes): each frozen corpse is still
  one call when in view. Measured, the calls left are mostly items and the
  racks, not corpses.
- **The duel** runs the same code (its corpses freeze too); checked: New
  Game, Fighter, the ring, rung 1 won.
- **Test aid:** `corpses <n>` (1 to 60; the ` menu's "lay 10 corpses" /
  "lay 25 corpses"): `fighters::strew` makes a slight body in a drawn kit on
  body 9 and lays it down lying within 15 m of the middle, two transactions
  each (a transaction reads what was committed before it: in one, every
  other corpse had no voxels). In the match only when the server runs with
  `DM_AIDS=1`.
- **Fixed on the way:** an extra body's spilled gut threw in `drawSpills`
  every frame (its matrix past the two bodies' ten), so nothing after it was
  drawn; extras' spills now draw as 7500000 + 5 × body + k. The hung items'
  matrices past the eight are made when wanted (their draw ids still overlap
  the duel's for bodies 3 to 6: not changed).

### As built (slice 6, second half)

All in `render.js` (and one throttle in `main.js`); no knob, no rule, no
server change. Measured the same way (a temporary harness in the page: the
script's time and the GPU's by a timer query each frame, draw calls
counted), 6 fighting, night, steady snow, the pane hidden (a background
page: its fps follows the pane, not the page, so it is shown but not
trusted). "Pinned": the view held at eye height looking over the middle,
where the corpses lie, so the two builds see the same; "own": the
player's view as it came. Before: cd62e25's page, same server.

| case | build | script median ms | draw calls | GPU median ms | fps (pane) |
|---|---|---|---|---|---|
| 0-5 corpses, pinned | before | 3.2 | 400 | 30-37 | 10-30 |
| 0-5 corpses, pinned | after | 2.9-3.1 | 350-385 | 17-19 | 24-36 |
| 0-5 corpses, own | before / after | 3.3 / 2.7 | 400 / 390 | 20 / 16 | 7 / 15 |
| 60 corpses (+ ~250 items), pinned | before | 18-25 | 640 | 42-73 | 4-11 |
| 60-67 corpses, pinned | after | 3.8-4.4 | 320-450 | 23-24 | 28-60 |
| 60 corpses, own | before / after | 22-23 / 4.1-4.2 | 710-790 / 340-390 | 52-53 / 22-23 | 9-12 / 22-48 |

So 50-70 corpses now cost about 1 ms of script and 5 ms of GPU over none.
**60 fps is not met in the pane in snow at night**: the GPU's 17-24 ms is
now mostly the light in the air (the snowfall's air pass: about 12 ms of
the 23; with no air about 11 ms in all) and the place itself (about 10 ms).
Neither was cut (each would change what is seen). Clear weather should
hold 60 on this Mac (a guess from the 11 ms without the air).

- **The still batched** (`stillFrame`, `buildBatch`, `drawBatches`): a body
  frozen (`b.still`), or with the same pose and instances BATCH_SETTLE (60)
  frames (the racks' weapons, an item lying, a body lying still), drawn
  plainly (no hidden part, no clear centre), joins the batch of the
  BATCH_CELL (8 m) square it lies in: one instance buffer (20 bytes a voxel)
  and one texture of bones (BONE_TEXELS: four columns and its rest; RGBA32F
  BONE_TEX_W wide), drawn by BATCH_VS (VOXEL_VS reading its bones from the
  texture) in one call a square in the view (culled by the square's bounds)
  and in each sun cascade (into the kept atlas, redrawn when a batch is
  made again). Made again only when one joins, leaves, moves or is
  re-shaped; a re-colour (paint: `tintBody`) is copied into it in place; its
  snow cap and a hover tint (drawn apart, one by one) are a texel a body
  (`uLookTex`), sent when they change: the snow on a batched corpse is the
  same as one drawn alone, voxel for voxel. With the batches, the flames'
  shadows count only the batched as standing still (a fighter pausing 20
  frames near a torch used to redraw that flame's six faces of the place,
  twice); the redraws went from about 4 a second to none while nothing
  moves.
- **Hidden faces** (`faceMasks`): each voxel's faces against another drawn
  voxel of the same part, bones and weight, neither dented, are left out in
  the vertex shader (`aFaces`, `uFaces`): most of a body's cube faces are
  between two of its voxels. Not for the highlight (its grown cubes overlap)
  or a body in the clear centre (its pixels are thrown away, so what is
  behind them shows). The cube is drawn by indices (24 corners, not 36).
- **Depth first** (`depthFirst`): the place's and the bodies' depth is drawn
  alone first (the shadows' programs; `invariant gl_Position` so the depths
  match), then each is lit only where it is nearest (LEQUAL): the flames'
  soft shadows and the sky's look worked out once a pixel. This, with the
  hidden faces, took the flames' cost from about 30 ms to under 1.
- The voxels' program's light is set once a frame, not once a body (its 32
  flames' uniforms were sent for each body).
- **Mesh rebuilds** (`main.js`): a body re-shaded only (`set.look`: its
  pallor, its cold, its bands, all in steps) is rebuilt one a frame, and
  not in a frame that rebuilds a body for its voxels; a cut or a wound
  still shows at once. The rebuild itself (about 10 ms) was not made
  cheaper.
- **Checked**: the same frame drawn with all of this off and on: 0 pixels
  differ for the batches; 4-8 pixels (at most 4/255) for depth first; the
  hidden faces a few hundred to a few thousand of 786 000 pixels at most
  3-7/255 (the sun's shadow at voxel edges, a guess: the polygon offset met
  a face no longer drawn); close to a wounded corpse, 213 pixels, 4 over
  8/255. Screenshots `dm6b-corpse-*.jpg` (scratchpad): the player's own
  wounded corpse frozen and batched, and drawn one by one. Test aids, not
  knobs: `r.batch.off`, `r.facesOff`, `r.depthOff` on the renderer object
  (each true: that part drawn the old way), for checks like these.
- **Not checked**: fire thawing a batched corpse in play (by the code: new
  voxels change its instances, so it leaves its batch that frame); a
  corpse in armour (the bots' corpses in this run lay without their shells);
  the GPU on another machine or a full-screen window.

### As built (slice 6, third part)

The air (the snow's fog, the fires' plumes) and the flames' light made
cheaper; nothing is meant to look different.

- **The flames' soft shadows** (`render.js`, the lit programs): a flame's
  shadow is looked up only where its light could change the pixel by at
  least `FLAME_SHADOW_LEAST` (0.0015 of full, below 1/255): its colour times
  its fall-off times the angle times the part a shadow can take away. Far
  or faint flames are added unshadowed. Same frame, before and after: at
  most 1/255, on 0.4-1.5% of the pixels.
- **The air's march** (`render.js` air pass, `air.js`): each ray first finds
  which plumes it passes within `AIR_PLUME_NEAR` (4 m, plus the wind's
  lean) of, as a column from the fire up `Air.PLUME_TALL`; each step sums
  only those (`Air.airAtSome(p, plumes)`; `airAt` is all of them). The key
  light's shadow along the ray is stepped in light space (two points, not a
  matrix a step). Same frame: 0 pixels differ.
- Tried and dropped: the lying snow in the depth-first pass (no gain: the
  GPU already hides what is drawn over); stopping the march early where
  only sky is seen (exact, no gain measured).
- Test aid, not a knob: `r.leastOff` (true: every flame shadow looked up,
  every plume summed), for same-frame checks like these.
- **Measuring**: WebKit's GPU timer counts idle time too (it read 17-25 ms
  for frames the GPU finished in 6-10). The numbers below are throughput:
  the same frame drawn 6-8 times back to back and waited for; the best of
  three. The Browser pane was a hidden, background page; 1024x768 unless
  said; one Apple GPU.

| case (view)                        | before: script / draws / GPU | after |
|------------------------------------|------------------------------|-------|
| night snow, 1-4 corpses (pinned)   | 3.8 / 329 / 6.4 ms           | 3.7 / 385 / 6.3 |
| night snow, 1-4 corpses (own)      | 3.6 / 356 / 6.6              | 3.4 / 298 / 5.8 |
| night snow, ~63 corpses (pinned)   | 5.2 / 353 / 11.1             | 4.4 / 355 / 9.7 |
| night snow, ~63 corpses (own)      | 4.8 / 390 / 11.7             | 4.3 / 301 / 10.1 |
| night snow, ~63, 1920x1080 (pinned)| 14.0 (GPU)                   | 13.0 |
| night snow, ~63, 1920x1080 (own)   | 13.6                         | 11.2 |
| day clear, 0-8 corpses (pinned)    | 2.7 / 316 / 5.6              | 2.7 / 325 / 5.1 |
| day clear, ~65 corpses (pinned)    | 5.9 / 380 / 8.1              | 4.2 / 232 / 7.2 |
| day clear, ~65 corpses (own)       | 5.2 / 323 / 7.3              | 3.6 / 252 / 6.7 |

  Under 16 ms in every case here. The "before" and "after" are separate
  runs (different corpses, the bots elsewhere); within one run, flipping
  `r.leastOff` gave 6.9 to 6.5 ms (few corpses, own view) and no clear
  difference at 1920x1080 with 63 corpses (10.8 / 10.9). Draw calls and
  script times move with where the bots and corpses are, not with this
  change. The fires' plumes keep the air pass on in clear weather too.
- **Checked in play** (night snow, 63 corpses, about 4 minutes, bots
  fighting): corpses woken by walkers 49 times, frozen again 46 times, each
  about 16-19 s after; no page errors; the bots' log has many `paint: slow
  down` lines (their paint rate, not the renderer). Oil lit beside a frozen
  corpse: it stayed frozen and batched, and lost no voxels in 20 s, so fire
  thawing a corpse was not seen. The duel page loads and runs.
- **Not checked**: a corpse in armour (the laid and the bots' corpses were
  bare); a retina or full-screen window (per-pixel costs grow with the
  pixels: a guess, over 16 ms at twice 1920x1080); another GPU.

### As built (fix-ups 2: "slow down" after laying corpses)

- **The cause**: the store has one writer at a time. Laying a corpse
  (`fighters::lay_in`) holds it 0.6-1.5 s on this Mac: removing the dead
  body's 6,700 voxels takes about 0.45 s, forgetting its 60 items' voxels
  about 0.6 s. The `corpses` aid laid 25 back to back (two transactions
  each) on the asking page's own thread and took the writer straight back
  after each, before any waiting connection had it: the host's connection
  waited 15 s and 14 s for one write, the page's own 24 s. Meanwhile the
  bots' lines queued in the socket and were then read in a heap; the
  limits (one-second windows) judged the heap as sent at once. The snow
  fill was not the cause.
- **The fix**, two parts:
  - The aid's work: `fighters::strew_apart` lays the corpses on a thread of
    its own (one strew at a time: they share the spare id), and `strew`
    lets the writer go for `STREW_GAP` (15 ms) after each transaction, so
    every waiting write gets in between. A page now waits at most one
    corpse's transaction.
  - Lines judged as they came: `session::read_apart` reads each socket on a
    thread of its own and stamps each line when it comes in (up to
    `LINES_WAITING`, 4096, waiting; past that the reader stops reading, as
    before). Every rate limit (`Rate::allow`, `session::allow`) judges the
    line at that stamp, and so do the match's checks (`dm-at`'s move check,
    `dm-pong`'s round trip, a blow's `check_blow`) and the start and end of
    a held wrap, pull or strap. The same for every page and the host.
  - Why not a looser limit or a bigger burst: the limits are as strict as
    before, by the server's own clock. A page cannot move the stamp; it
    can only send, and lines that came in faster than allowed are refused
    as before. What changed is only that a line is not blamed for the
    time the server took to get to it. Lines that bunch on the way (the
    network, or a page that stalls and sends a backlog) still count as
    bunched; the page's own senders do not catch up after a stall (paint
    goes once per 0.1 s, not owed), so this was left.
- **Counts** (the reproduction: night, snow, heavy, fill 60 mm, 25 corpses,
  4 s later 25 more; the bots' log over the next two minutes):

  | line                                | before | after |
  |-------------------------------------|--------|-------|
  | `paint: slow down`                  | 238    | 0     |
  | `stance: slow down`                 | 91     | 0     |
  | `wrap`/`wrap-done`/`-stop` slow down| 1      | 0     |
  | `wrap-done: the wrap takes N ms`    | 1      | 1     |

  (Before: two runs, 129 and 238 paint lines; the owner saw 179 paint and
  31 wrap lines. With the strew on its thread but lines judged when read,
  the wrap-done "takes" refusal came 7 times.) The
  `no roll on the belt` / `no wrap was started` lines left come from a bot
  that has used its rolls and keeps trying (its mind, not this).
- **Found, not fixed** (for the owner): `lay_in` reads the store as it
  was when its transaction began, so `unmake` finds the dead body's items
  still on it and removes them, after `to_corpse` and `drop_belongings`
  have moved them to the corpse and the floor. A dead extra fighter's
  corpse is laid bare and its weapon, armour and rolls are gone (a check:
  60 items on the body before, none on or by the corpse after). This is
  also about half a death's cost. Fixing it puts about 60 items in the place
  per death, which is a design question.

### As built (corpse gear: a dead fighter's kit stays with its corpse)

- **The cause** (above): `fighters::unmake` found the items on the dead
  body in `tx.read()`, the store as the transaction began, so it removed
  the armour `armour::to_corpse` had just put on the corpse and the
  weapons and rolls `respawn::drop_belongings` had just put on the floor.
- **The fix** (`fighters::unmake`, `on_body`): the items are still found
  from the committed rows, then each is looked at again with this
  transaction's writes (`tx.items.get`), and only what is still on the
  body (or inside what is) goes. Now a dead extra fighter's corpse keeps
  its armour and its other gear lies beside it, as the duel's clone's
  does (the same calls in the same order). What still goes with the body:
  the 40 pieces on its own armour stand (`Place::Stand`: the stand's, not
  its gear; the next body on that id is given its own). The match's end
  (`R`'s reset) takes the corpses' armour and the lying gear away, as
  before. No knob, no format change.
- **Test**: `a_laid_fighters_items_survive` (a fighter's 20 items: none
  gone, none left on the gone body, its 16 worn pieces on its corpse,
  their voxels kept); it fails with the old `unmake`.
- **The shell** (`main.js`): a plate wearer's shell (body `SHELL + id`) now
  carries its wearer's `still` and `bound`, so a frozen corpse's plate is
  frozen with it (kept shadow, drawn only in view, batched at once). Before,
  the shell joined the batch only after `BATCH_SETTLE` frames, and with
  `r.batch.off` it was drawn and shadowed every frame.
- **Measured** (this Mac, release build, fresh match store, 25 corpses by
  the `corpses` aid, no bots):

  | per corpse laid (`lay_in`'s transaction) | old `unmake` | fixed |
  |---|---|---|
  | range, ms | 502-1271 | 481-544 |
  | median, ms | 566 | 499-509 |

  So about 60 ms less a death, not half: most of the item cost was the
  stand's 40 pieces, which still go, and the body's voxels. Bots' real
  deaths in play: 393-641 ms; one 2.9 s while `cargo test` ran beside it.
  Old: 25 corpses, none in armour, 4 items lying; fixed: 25 of 25 in
  armour (1, 12 or 16 pieces by kit), 119 items lying.
- **Frame cost**, 52 corpses (21 in plate, the rest cloth or mail, which
  only recolour the body) and about 120 dropped items, night, snow 700,
  1024x768, the pinned view over the hall from (14, 14); throughput as in
  slice 6, third part (7 draws back to back, waited for, best of three);
  the bots' seats empty (`CLASH_NODE` unset to a missing node: a bot
  killed the player mid-measure, which reloads the page). "No shells" and
  "no corpses" are the same frame drawn without them:

  | | GPU+draw ms | draw calls | script ms |
  |---|---|---|---|
  | batched, kitted (fixed shell) | 7.9-8.1 | 247 | 3.5 |
  | batched, kitted (old shell) | 8.3-8.6 | 247 | 3.3-3.4 |
  | batched, no shells | 7.1-7.3 | 247 | |
  | batched, no corpses | 6.1-6.3 | 247 | |
  | `r.batch.off`, kitted (fixed shell) | 7.3-7.6 | 611 | 2.9-3.4 |
  | `r.batch.off`, kitted (old shell) | 9.1 | 676 | 3.2 |
  | `r.batch.off`, no shells | 7.0-7.3 | 601 | |

  So the plate costs under 1 ms of GPU over bare corpses, no draw calls
  while batched; nothing else was needed. All 52 corpses, their shells and
  all 115 dropped items drawn were frozen and batched. With bots fighting
  (an earlier run, 50 corpses): 10.5 ms with shells, 9.0 without, 6.5
  without corpses (a different view).
- **Checked**: the same frame batched and one by one: 0 pixels differ
  (the shell itself covers 263 000 pixels close up). Screenshots
  `dmgear-frozen-batched.jpg`, `dmgear-one-by-one.jpg` (scratchpad): a
  fighter-kit corpse (mail and light plate). The katana by it taken with
  E (TAB: left hand, katana). In play, a bot killed by a bot lay in its 10
  remaining pieces, frozen and batched with its shell; a naked-kit bot's
  corpse kept its fauld. The match's end (10 minutes) made the arena
  fresh. The duel: New Game, Man, Fighter, Start, the ring, rung 1, the
  clone fighting.
- **Not checked**: taking armour off a corpse in the match; a full match
  with many deaths (in 10 minutes the bots killed twice); the end-of-match
  reset's time with many kitted corpses lying (it now removes their
  items: a guess, a second or so for 50); the bots' helper restarted once
  at the match's end ("the server is silent") while `cargo test` loaded
  the machine (a guess: the load, not this).

## 10. Not in this design

Teams; several maps or a vote; private matches by link; growth carried
across matches or a career; chat; ranked play; spectating beyond a full
match's offer to watch; mobs or creatures in the match; firearms in the
arena's racks **(guess: they stay out, as in the ring)**.
