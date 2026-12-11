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
