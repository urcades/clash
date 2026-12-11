# Instant hits and a bigger box

Written 2026-12-11. Approved by the owner 2026-12-11 ("i approve").

## 1. What was asked

After a playthrough, the owner: "I can move around fluidly + quickly in the
game, I can attack like normal, and the animation for everything triggers
fluidly, but other players seem to be massively laggy, and when I attack
another player, it seems to take a while before my attack is registered on
their body (in the form of damage, or voxels being removed)".

## 2. What was found

- The live server runs on the smallest box: one shared virtual CPU (the
  `sleepy` size). It holds the game server and the bots' helper, which plays
  five bots. In the hour of the owner's play the box ran at up to 0.92 of a
  core for about 12 minutes; the slowest 5 % of requests took 925 ms; the
  bots' lines arrived bunched ("again too soon"). Everything queues on a full
  box: other bodies' poses arrive late and in bursts, and a blow waits before
  it is judged. Not checked: how hard the provider throttles a shared CPU
  after a busy spell (guess: hard, which would explain "massively").
- A blow today: at contact the page sends the strike line and stains the
  blade, nothing more. The cut, blood, the blow's sound, the hit-pause and
  the flinch all wait for the server: the trip there, one transaction, the
  trip back (the `struck` reply to the attacker; the `changes` and `wounds`
  frames to every page). The page carves nothing itself. It already works
  out which voxels the blade's path meets (`Cut.preview`, the server's own
  meeting order), but how deep a cut goes is decided only on the server
  (momentum walk, a roll of 850 to 1150 per clicked swing, tissue rows,
  armour, guards and parries).

## 3. The owner's answers

- Fixes chosen: "Bigger box and instant hits".
- What the page shows at contact: "3 seems best of both worlds": the blow's
  feedback at once, plus the surface voxels the blade surely went through.
- When the server disagrees: "yeah, 1 with 3 seems right": the voxels go
  back at once when the reply says otherwise, and the guess is cautious, made
  only where the page sees nothing that could stop the blade.

## 4. The bigger box

Move the live bog from `sleepy` to `xsmall` (2 vCPUs, burstable, 2 GB,
$18 a month; it used at most 717 MB in the hour measured). The owner adds a
card at the Flower panel first (the provider requires it for a box of its
own); Claude then runs `flop bog resize clash xsmall`. The site is down while
it moves; the data volume moves with it. `small` (4 GB, $32) if memory runs
short. Measured after: CPU share, the slowest requests, a blow's time from
contact to reply.

## 5. Instant hits

One rule for every page and body (player, clone, bots; duel and deathmatch):
the code runs wherever a page's own fighter strikes.

**At contact, at once** (the frame the strike line is sent, today's `cutFrame`
→ `sendStrike`; live, flail and missile contacts the same):

- The blow's sound, chosen from what the page knows (weapon, the meeting's
  first tissue or armour from `Cut.preview`), not the server's tally.
- A small blood splash at the contact point, only if the first thing met is
  flesh (guess: a third of today's blood for a cut of that depth).
- The hit-pause (`strike.hit_pause_ms`) and the target's flinch, started at
  contact. The server's reply no longer starts them; it can still stop the
  swing where the server says (a parry, a clash).

**The predicted cut** (the cautious rule):

- Only for a clicked swing or a thrust, not live, flail or missile contacts
  (guess: their force is too uncertain to call).
- Only the surface: the voxels the path meets in its first few millimetres
  of flesh (guess: the first layer, at most `hits.predict_voxels`, 24), taken
  from `Cut.preview` in the server's meeting order, so the reveal queue shows
  them as the blade sweeps past, as now.
- Only when the page sees nothing that could stop the blade: no worn piece
  over the contact point, no shield, no weapon or guard of the target's
  within reach of the path, the target not mid-parry, and the blow's
  momentum at least `hits.predict_min` of what flesh needs (guess: twice).
- Never for a body that is not drawn from this page's own positions in the
  last `dm.interp_ms` (the deathmatch's puppets are struck where they were
  drawn, which the server's blow check already accepts).

**When the reply comes:**

- The `changes` frame removes what the server removed, as now. A predicted
  voxel the server did not remove is put back at once (the owner's choice 1);
  the blood splash stays as a brief splash.
- With no reply after `Cut.REVEAL_AFTER_MS` (400 ms) the prediction is put
  back too, and comes again with the frame if the server took it.
- The victim's page and spectators are unchanged: they see the cut when the
  server's frame arrives.

**Measured:** how often a prediction is put back, by cause, in duel-sim and a
scripted deathmatch (a target is: under 5 % of predicted blows); the time
from contact to the first visible change (target: the next frame); no change
in what the server stores (the predicted voxels never reach the server).
New knobs: `hits.predict` (on/off), `hits.predict_voxels`, `hits.predict_min`.

## 6. Slices

1. The bigger box (the owner's card first). Measured before and after.
2. Feedback at contact: sound, splash, hit-pause, flinch.
3. The predicted surface cut and its correction.

## 7. Not in this design

- Making the bots cheaper (the third fix offered; not chosen now). On the
  side list.
- Smoother puppets in the deathmatch (a longer `dm.interp_ms`, or prediction
  of where a body is going): the bigger box is expected to fix most of the
  lag in other bodies; looked at again after slice 1 is measured.

## 8. As built

### As built (slice 2)

Feedback at contact, for every page's own fighter (the player, the duel's
clone, the bots the bots' host plays; never a puppet): `ownFighter` in
main.js. Victim and spectator pages are unchanged.

- **What is met first** (`game/client/hits.js`, `window.Hits`, new, in
  `page.rs` FILES): `Hits.first(samples, bodies, reach, solids, row,
  covered, cap)` runs `Cut.preview` on each body the strike names and
  `Bout.weaponTouch` along the path; the earliest wins. A held weapon met
  first returns `{ kind: "weapon" }` and nothing is felt at contact (the
  server's `clash` frame is heard and pauses as before). Else `{ kind
  ("flesh" | "bone" | "armour"), body, voxel, at, firstAt, hits, rigid }`:
  armour when a worn piece lies within two cells of the voxel
  (`armourOver`, main.js, on the cover cache `underArmour` used, now
  `coverOf`) or the voxel is a body's shell. `Hits.surface(met, cap)`: the
  flesh voxels met in order before the first bone or shell, at most `cap`
  (`hits.predict_voxels`): **slice 3's hook**, the voxels it may predict.
  `Cut.rigid` now keeps `voxels` (the set's voxels in its order), so a
  preview index names its voxel.
- **At contact** (`contactFelt(c, h, now)`, main.js, called from
  `sendStrike` once the line is sent, `liveFrame`, the flail's contact,
  `missileAwait` for arrows, bolts, rounds and throws), the record is
  marked `felt` and:
  - the blow's sound: `SoundEvents.describe("blow")` with the tally of
    the surface voxels (skin, fat, muscle... as if cut), the part's state
    before, the worn armour (`blowArmour(..., peek)`, with `dent: 1`), the
    guessed momentum;
  - a splash where it met flesh (blood only, not ooze or oil):
    `Blood.spray` of `hits.splash_pm` of a fresh spurt's first burst of
    the surface's size (`Blood.freshDrops`, new; `Hits.splash`): about 7
    drops for a full layer, thrown along the blade's travel;
  - a clicked swing's hit-pause (`Bout.pause`, now exported), while its
    swing runs;
  - the struck bodies' flinch (`Cut.flinch`), from a guessed momentum ×
    `hits.flinch_pm`: a swing's `base_momentum` raised by its charge at
    `strike.charge_gain` (`Hits.swingMomentum`), a live weapon's or flail
    head's weight at its speed (`Live.momentum`). Missiles: no pause and
    no flinch, as before.
- **The reply** of a felt blow: `Bout.answer` is given pause 0 and now
  merges with a running pause (`pause`, the same as before when none
  runs), so it still stops the swing where the server says and pauses no
  more; no flinch is set again (the mind's `Senses.struck` still comes
  with the reply, so minds are unchanged); `noiseAt` makes the noise for
  ears and outlines but plays no sound; `hearBlow` plays the blow with
  `after: true` (`SoundEvents` blow facts, `sound.js` `blowAfter`): only
  what the server's tally adds (bone, crushing, lodged or through, a
  piece off). The cry still comes with the reply. A refused blow's sound
  and splash stand; the splash's paint lands as any drop's.
- **Knobs** (4, after `clone.target_crowd`): `hits.at_contact` 1 (0: as
  before), `hits.splash_pm` 333, `hits.flinch_pm` 750,
  `hits.predict_voxels` 24.
- **Test aid**: `window.duelHits()` (strikes sent, felt, contact to first
  feedback and to the reply, median/p90/max, reset each call);
  `?hitscheck` logs it every 10 s, and the bots' host gets it with
  `DM_HITSCHECK=1`.
- **Tests**: `hits.test.mjs` (first met in Cut.preview's order, two
  bodies, armour and bone, a held weapon first on the recorded sword
  scene, the surface, the momentum and the splash, the reply keeping a
  contact pause and, with none, the pause as before); `sound-voice`: every
  blow's after part builds.
- **Measured** (this Mac, release build, port 8097, `DM_AIDS=1`
  `DM_HITSCHECK=1`; contact = the frame the line is sent):
  - *Deathmatch, busy* (me plus five bots, 25 laid corpses, midnight,
    snow 700; the bots' own blows on the bots' host, 10 s windows):
    `hits.at_contact` 1, 13 windows, 49 blows sent: 45 felt at contact
    (0 ms); the 4 that met a held weapon first waited for the reply as
    before. Reply 14-38 ms after contact (window medians 14-35). Knob at
    0, 8 windows, 32 blows: first feedback = the reply in every window
    (medians 15-23 ms, p90 up to 48 ms): the pause and flinch came with
    the reply, the sound up to `BLOW_WAIT_MS` (120 ms) later.
  - *The ring with 100 ms of round trip* (a delaying proxy, 50 ms each
    way, in front of 8097; the player's sword on the clone, rung 1): felt
    at 0 ms, reply at 111 ms. Knob at 0 not measured here (the clone bled
    out first); by the deathmatch's numbers it is the reply, 111 ms, and
    the sound later still.
  - `duel-sim 40 8` runs (14 min; it loads bout.js, not main.js: the
    `answer` change only).
- **Checked on the page**: New Game, Fighter, the ring, rung 1: the
  player's blows heard and felt at once, the clone cried out, bled out,
  the report and "rung 1 won" (`hits2-ring-blow-lag100.jpg`,
  `hits2-ring-rung1-won.jpg`); the deathmatch at night in snow with five
  bots (`hits2-deathmatch-night-snow.jpg`); no console errors from this.
- **Not checked**: the owner's ears (whether the contact sound plus the
  reply's after part sounds right); the splash seen up close (too quick
  to screenshot); a flail, live, arrow or thrown contact on the page
  (wired the same way, not exercised by hand); a clone blow on the player
  in the ring (the clone struck rarely in the time).
- **Left / guesses**: the flinch from a guessed momentum (`hits.flinch_pm`
  750 of the attack row's momentum, the roll and speed left out); a
  through-cut that the server lets pass now pauses too (before, only a
  stopped blade paused); the splash's speed and spread are constants in
  hits.js; the grip and forearm (`Cut.whole`) are not previewed, only the
  blade; the cry stays with the reply.

### As built (slice 3)

The predicted surface cut, on the attacker's page only (the player, the
duel's clone, the bots the bots' host plays), for clicked swings and
thrusts (`sendStrike`); never live, flail or missile contacts. Victim and
spectator pages are unchanged.

- **Hidden, never removed.** A predicted voxel is left out of its body's
  MESH only (`Hits.view(book, id, set)`, used where the body's mesh is
  built: `Voxels.exposed` gets the set less the hidden voxels; the memo
  diffs by content, so it is reused). The page's voxel set, its rigid
  record, the paint's surface (`paintInstance`: `Voxels.shownIndex` of the
  whole set while anything is hidden), the sound tally, the hands, the
  hinges and every strike line stay the server's. So nothing the page sends
  changes, and putting a voxel back shows it and its paint exactly as they
  were (they never left). On the bots' host (headless) nothing is drawn:
  the book is kept (for the measure) and no mesh is rebuilt.
- **The rule** (`Hits.predictable(layer, g)`, layer = slice 2's
  `Hits.surface`): none when the contact is blunt, lands with the flat
  (`Hits.flat`, a port of `strike::flat_on` with `meet.flat_deg`), a held
  weapon or shield of the target's comes within `hits.predict_near_mm` of
  the path (`Hits.solidNear`: the foe's solids made that much thicker, met
  by `Bout.weaponTouch`), or the target's guard is up or was pressed within
  `parry.window_ms` (`guardedNow`; a puppet's guard is not known: its posed
  weapon is, by solidNear). Then the longest run of the layer, in the
  meeting order, with no hard worn piece right over it (see "The armour
  rule, revised" below; first built as any piece within two cells) and
  each voxel's need × `hits.predict_min` within the momentum. Need
  (`Hits.needs`): the server's edged walk with no bind, each voxel's
  max(shear_y, `strike.floor`) over what the voxels before it cost
  (shear_f × `strike.cut_cost`), from the flesh rows `Hits.FLESH` (a test
  reads them from arms.rs). Momentum (`predictMomentum`): slice 2's swing
  guess × 0.85 (the lowest roll) × the striker's muscle ‰ (the server's
  drive_blow_pm) × its wind strength.
- **The book** (`Hits.book`; main.js `predictBook`): `Hits.predict` makes
  the removals, held in the cut's reveal queue (`Cut.hold`) and hidden as
  the blade reaches them (`applyHeld` → `Hits.show`; the same frame as the
  contact when the blade is already past them). Settled by: `error strike:`
  (`Hits.refused`), a reply that removed nothing (`Hits.answered`: a
  parry, a clash, armour or too little momentum), the first `changes`
  frame of the body after the reply or with a removal in it
  (`Hits.arrived`: what it removed stays hidden until the server's change
  is applied, `Hits.applied`; the rest shows again at once and leaves the
  queue), or `Cut.REVEAL_AFTER_MS` (400 ms) after the strike
  (`Hits.due`: put back; the frame, if it comes later, removes as any).
  A snapshot or a dropped set forgets the body's predictions.
- **Knobs** (3, after `hits.predict_voxels`): `hits.predict` 1000 (0: off),
  `hits.predict_min` 2000 (twice), `hits.predict_near_mm` 100 (a guess).
- **Test aid**: `window.duelHits()` has `predict` (clicked blows felt,
  predicted, voxels, kept, put back by cause, `backPct`, contact to the
  first voxel hidden in ms and frames, and the reasons none was taken);
  with `?hitscheck` (the host's `DM_HITSCHECK=1`) each put-back is logged
  (`hits back: {...}`).
- **Tests**: `hits-predict.test.mjs` (the flesh rows are arms.rs's, the
  need, the rule and its reasons, solidNear and the flat, a prediction that
  never touches the set, partly kept, put back when refused, parried or
  stopped by armour, on the timeout, a frame before the reply, a body made
  anew).
- **Measured** (this Mac, release build, port 8097, `DM_AIDS=1`
  `DM_HITSCHECK=1`, me naked plus five bots, 25 corpses, midnight, snow
  700; the bots' blows, on the bots' host, 30 windows of 10 s):
  - 325 blows sent, 136 of them clicked swings or thrusts felt at contact;
    **2 predicted** (2 voxels), both kept by the server, none put back.
    Not predicted: 131 for a worn piece within two cells of the surface (every
    kit wears something; the naked kit a cloth fauld), 3 for momentum. Both
    first voxels hidden the frame of the contact (0 frames).
  - An earlier run (35 windows) on a store whose fresh arena kept failing
    (see below): 134 clicked, 26 predicted, 26 put back: 25 "no reply" (the
    400 ms timeout: that match's replies came seconds late or never), 1
    "not removed" (a dagger thrust: 3 of 4 voxels kept). It shows the
    timeout and the partial correction working, not the rate.
  - The target (under 5 % put back) cannot be judged from 2 blows. Under
    the owner's rule ("only where the page sees nothing that could stop the
    blade") almost every deathmatch blow meets armour near the cut, so
    almost none is predicted. **Question for the owner**: whether cloth or
    padding counts as "a worn piece that could stop the blade", or "near"
    should be "over" (two cells now).
  - duel-sim: it models the server and has no voxels, so it predicts
    nothing; it still runs (`duel-sim 40 8`, the free-for-all row as
    before: 7.6 kills a run from the spawns).
- **Same input, nothing sent changes**: the bots' host's recording
  (`BOTS_RECORD`, 5754 frames, the clean run's first minutes, which held
  its 2 predictions) played again with `bots-replay.mjs`, once as recorded
  and once with `hits.predict 0` in its tuning frames: the 36461 lines sent
  are the same, byte for byte, drawn (`--headless 0`, where the mesh view is
  used) and headless. The host's cost (that replay, headless, CPU time):
  172.6 s with prediction, 170.0 s without (+1.5 %, one run each).
- **A database finding** (not changed): after the corpses aid was sent three
  times into one store (75 corpses), the match's fresh arena failed each
  time with "write transaction killed: its writes reached 67108894 bytes,
  over its 67108864 byte limit", and a new match began on the old arena,
  over and over; strikes then went unanswered for seconds.
- **Not checked**: a prediction seen on screen (the browser pane's player
  did not swing for me: no pointer lock there, and G or K sent no clicked
  strike in the ring; the duel's clone fought but struck no clicked blow in
  the minute watched); the ring with 100 ms of lag; the owner's eye on
  whether a hidden surface and a put-back look right.
- **Left / guesses**: `hits.predict_min` twice and `hits.predict_near_mm`
  100 are guesses; the need ignores the edge's bind (how many voxels it
  meets at once), a thrust's legs and pain; a target whose guard this page
  does not know (a puppet) is judged by its posed weapon only; the cut's
  blood stays slice 2's splash.

#### The armour rule, revised (slice 3, the owner's "yes to both")

- Only a worn voxel of metal or hard material (`Hits.HARD`: steel, iron,
  wood, obsidian, stone, mail, by items.rs MATERIALS index) keeps a
  prediction off, and only right over the voxel: on its own cell or one of
  its six faces (`Hits.hardOver`, on `coverOf(body).hard`, built with the
  cover's keys). Cloth, padding and leather do not; a piece two cells off
  does not. Leather counted as soft is a guess (its shear_y, 30, is
  cloth's kind, 25; padding 12).
- Slice 2's feel and sound are unchanged: a flesh voxel with any piece
  within two cells is still felt as "armour". A prediction treats it as
  flesh first (`Hits.fleshFirst`) and takes slice 2's surface of it.
- **A spear swung is blunt** (found by the measure): the page called a
  swung spear's contact "edge", so the rule took its swings for cuts (10 of
  17 put back in the first run: the server strikes a piercing zone that is
  not thrusting blunt, removing nothing). Now `Hits.strikesBlunt(Cut.head(row),
  contact)` counts a blunt head, or a piercing one not thrusting, as blunt.
- Tests: two more in `hits-predict.test.mjs` (the hard set against
  items.rs, over versus near, flesh first; a spear swung and thrust).
- **Measured** (as before: release, 8097, me naked plus five bots, 25
  corpses, midnight, snow 700, 30 windows of 10 s; the bots' blows):
  - First run, the new armour rule only: 157 clicked, 23 predicted, 17 put
    back (74 %): 10 spear swings (above), 6 through soft armour (the server
    says cloth or padding absorbed 51-89 % of the momentum: a katana's
    edge and five spear points), 1 refused.
  - Second run, with the spear fix: 82 clicked, **24 predicted (120
    voxels), 10 put back (42 %; 57 of 120 voxels)**: 5 nothing removed
    (spear points through soft armour, 34-61 of ~100-130 absorbed), 5
    partly (4 spear points taking 1-13 of a guessed 7-14 skin voxels, a
    broadsword 1 of 2). Not predicted: 24 hard armour, 19 momentum, 9 a
    weapon near, 6 blunt. Every first voxel hidden in the frame of the
    contact. Far from the 5 % target.
  - Same input: the second run's recording (8139 frames) played again
    with prediction on and with `hits.predict 0`: the 47390 lines sent
    are the same, byte for byte (headless; 279.5 s and 281.1 s of CPU).
  - Why, as far as I can tell: soft armour over the entry does not block,
    as asked, but the server's walk spends most of the blow in it; and a
    point's run of skin (a graze along the surface) is guessed with the
    edge's cost, while the server's point pays `strike.pierce_cost` × the
    zone's `pierce_pm` and stops sooner. Two choices for the owner (not
    built): a soft piece right over the entry cuts the guessed momentum by
    its material's absorb share instead of blocking; and a point's need
    uses the point's cost (or a point predicts only its first voxel or
    two).

#### The guess follows the server's rules (slice 3, the coordinator's "do both")

- **Soft armour paid for, as strike.rs's armour layer.** The item rows
  `Hits.ITEM` ([shear_y, shear_f, absorb_pm, point_pm] by items.rs
  MATERIALS index; a test reads them from arms.rs ITEM_MATERIALS). The
  first soft worn voxel(s) over a voxel of the walk is the blow's armour
  layer (the server charges only the first armour step): each passed when
  the momentum ≥ its yield (an edge: shear_y × `armour.edge_pm` / 1000,
  5.5 × shear_y: cloth 137.5 units, padding 66, leather 165; a thrust:
  shear_y × point_pm / 1000 × the head's pierce_pm / 1000: cloth 15),
  costing (edge) shear_f × cut_cost × edge_pm / 10^6 or (point) shear_f ×
  cut_cost × `strike.pierce_cost` / 1000 × pierce_pm / 10^6, the layer
  paying its mean (`Hits.throughSoft`). Not passed, the server turns the
  blade and meets the rest blunt: nothing cut, none predicted ("soft
  armour"). Its absorb_pm only counts for a blow turned, so it is not used
  for a cut. In effect an edge rarely gets through cloth; a point does.
- **A point's cost** (`Hits.cutOf`): a piercing head thrusting yields at
  shear_y × pierce_pm / 1000 and costs shear_f × cut_cost × pierce_cost /
  1000 × pierce_pm / 10^6 (strike.rs); an edged zone thrusting cuts flesh
  as an edge (as the server does).
- **The margin** (`hits.predict_depth_pm` 500, replacing `hits.predict_min`;
  the knob count stays 652): the depth is the voxels the guessed momentum
  cuts in the server's walk (hard piece, soft layer, yield and cost voxel
  by voxel, `Hits.predictable`); taken: depth × 500 / 1000 rounded down, at
  least one; none under one voxel.
- **"Over" made to see a wound's floor**: the cells over a voxel are its
  own and, out from each open face (no voxel of its body there), up to
  three cells to the first of its body (`Hits.overKeys`; with no body, its
  six faces). The measure showed blows into a wound's floor met the piece
  over the old skin two cells out. A piece to the side, through flesh, does
  not count.
- **Only the cutting zones** (`Hits.bladeOnly`): for a weapon with a blunt
  zone (a spear's haft), only the run of the layer its non-blunt zones meet
  (Cut.preview per zone); a voxel the haft reaches first is met blunt by the
  server. Skipped as "haft" when none is left. The measure found spear
  thrusts whose point never reached the voxels the page took.
- Tests (14 in `hits-predict.test.mjs` now): the item rows against arms.rs,
  throughSoft (edge turned and passed, point, the mean), the point's need,
  the depth margin, over a wound's floor, bladeOnly.
- **Measured** (same setup, each run 30 windows; the bots' blows):

  | run | clicked | predicted | put back | causes |
  |---|---|---|---|---|
  | soft paid, point cost, margin | 96 | 10 | 6 (60 %) | 5 spear thrusts nothing removed, no soft piece seen over the entry |
  | + over a wound's floor | 119 | 39 | 15 (38 %) | 12 nothing removed (spear and katana points, broadsword edges), 3 partly |
  | + the server's walk for a later soft layer | 54 | 14 | 5 (36 %) | 5 spear points, nothing removed, no armour near 3 of them |
  | + only the cutting zones | 42 | **14 (25 voxels)** | **2 (14 %)** | 2 spear points into cloth, stopped early (stopped at 32 and 613 ‰) |

  Same input: the last run's recording (10508 frames) played again with
  prediction on and with `hits.predict 0`: the 61626 lines sent are the
  same, byte for byte (330.0 s and 334.7 s of CPU).
  Not predicted in the last run: 9 haft, 7 hard armour, 4 soft armour
  turned, 5 a weapon near, 1 flat, 1 bone, 1 momentum. Every first voxel
  hidden in the frame of the contact. 2 of 14 is above the 5 % target and
  too few blows to call it; the two left are a spear point stopped in cloth
  the page passed (a guess: a padding layer under the cloth counted in
  another step, or a mail cell met by the point beside the entry).

