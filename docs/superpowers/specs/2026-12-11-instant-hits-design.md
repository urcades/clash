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
