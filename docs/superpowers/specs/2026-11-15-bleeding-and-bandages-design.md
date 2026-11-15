# Bleeding and bandages — design

Date: 2026-11-15. The first of the four "later ideas" of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`); the others are armour that dents,
weapons taking damage, and projectile weapons. Read against the code at
3467870 (stage 3B-2 in progress on `stage-3b`).

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## 1. What the owner asked for

**(owner)** The original line: "a full cut starts a bleed that kills unless
bandaged".

**(owner)** A wound sets a death timer by where it lands:

1. "flesh wound, outer layer graze/cut — no meaningful bleedout"
2. "deeper wound, limb — they might have the equivalent of ~5 minutes before
   they bleed out"
3. "devastating wound, limb (sever, limb hanging by flesh, serious blunt
   trauma, major artery punctured — 1 minute until bleed out"
4. "neck slice — 30 seconds until bleed out"
5. "bisection/heart puncture — 15 seconds until bleed out"
6. "instant death wounds (head sever, devastating neck damage, total heart
   destruction — bleed out doesn't really apply"

**(owner)** "Everything 1-4 should be able to be bandaged to some degree, as
long as there's a working hand to do so."

**(owner)** The timings are rough: "i'm more thinking about how this would
feel as a combat limiter, or an action that would need to be addressed in
combat".

**(owner)** How the bleeding fighter feels the clock: in stages. Nothing for
the first part, then a clear woozy stage (slower, weaker, vision starting to
close), then passing out, then death.

**(owner)** Bandages are on the fighter, but few (about three rolls). "It
would be cool if bandages were physical items on the body that could be
dislodged or damaged or picked up and added to your own inventory."

**(owner)** What a bandage does: it buys time by severity (one roll closes a
deeper limb wound, turns a devastating one into a seep, only slows a neck
slice; a second roll closes it a step further), and once every wound is
closed, lost blood slowly returns: "a very light healing mechanic is a small
gift in an otherwise brutal game".

**(owner)** The clone bleeds by the same rules and bandages itself by a
simple rule from the start, not waiting for the clever clone (3E).

## 2. Goals, non-goals, anti-goals

Goals
- Wounds drain a body's blood at a rate set by what was opened and where;
  the owner's six thresholds are what one such wound alone does.
- Blood loss is felt in stages by both bodies: fine, woozy, passed out, dead.
- Bandage rolls are physical items worn on the body: seen, counted by eye,
  knocked off, cut, picked up.
- Wrapping a wound is an action with a cost in a fight: seconds spent
  exposed, a working hand, a roll used.
- A tied bandage is physical too and can be cut away.
- Light healing: with every wound closed, blood slowly returns.
- The clone wraps its own wounds by a simple rule, and can be pressed so it
  cannot.

Non-goals
- Healing of tissue: voxels do not grow back, bones do not knit, eyes do not
  return. Only blood returns.
- Fire, cauterising, tourniquets, stitches.
- A general inventory. The belt holds bandage rolls and nothing else.
- Aiming a bandage at a chosen wound.
- The clone choosing cleverly when to wrap, or picking rolls up (3E).
- Stamina (3C). Wooziness is not a stamina bar and uses none.

Anti-goals
- Any meter, number, icon or text for blood, for either body. The body
  shows it: pallor, sway, slowing, the view closing in.
- A hidden hit-point total. Blood is the one pool the master design allows,
  and no blow subtracts from it directly: only open wounds drain it, over
  time.
- A bandage that is a menu action: it must be a roll taken from the belt and
  a wrap that appears on the body.
- The pinned sword strike, the recorded strike lines and a blow's carving
  must not change. Only what follows from the wounds changes.

## 3. Blood and the bleed

- **(call)** Each body (player and clone; not loose pieces) has one blood
  amount, full at spawn and at reset. It is brought up to date from the time
  passed whenever the server touches the body (section 8), never by a blow.
- **(call)** Each open wound has a **bleed level**, set in the strike that
  makes or grows it, from what the strike opened there:

| Level | The owner's class | One such wound alone empties a body in | What makes it |
|---|---|---|---|
| 0 | graze | never | only skin or fat opened (no wound row today, and still none), or fewer than `bleed.graze_voxels` (start 4) blood-carrying voxels with no nerve among them |
| 1 seep | deeper wound | 5 min | blood-carrying tissue opened in a limb, the head, or the trunk's muscle |
| 2 grave | devastating | 1 min | the face of a cut that freed a limb or part of one; a limb wound that took the nerve strand (see below); a limb broken through; lung or gut opened |
| 3 neck | neck slice | 30 s | blood-carrying tissue opened in the neck past a graze |
| 4 core | bisection, heart puncture | 15 s | any heart voxel removed; the face left on the body by a cut that freed a piece holding the hips or the torso's lower half (judged by what the freed piece holds, not by the part the face lies on: a cut at the shoulder leaves a face on the torso and is a grave wound) |

- **(call)** "Major artery punctured": the body has no artery voxels, and
  adding them would change every body's voxels and so the pinned sword
  strike. The nerve strand already runs beside the bone in every limb, as
  the real artery runs with the nerve. A limb wound that removed nerve
  voxels counts as having opened the artery (level 2). No new tissue.
- **(call)** "Limb hanging by flesh" and "serious blunt trauma": a limb
  segment that becomes fully broken (the existing `breaks` level 2), or
  flesh that bursts under a blunt blow, opens a level-2 wound. Where the
  skin is whole it is an **inner** wound: it sprays nothing, and shows as
  the bruise over it darkening and spreading. Crushing short of a full
  break opens an inner level-1 wound once at least `bleed.crush_voxels`
  (start 12) muscle or organ voxels of one part are crushed, counted over
  all blows (one inner wound per part, which later blows raise). A crushed
  heart, lung or gut counts as crushed muscle does: it is not a puncture.
  A soft zone (gloves,
  bare fists) never opens an inner wound above level 1. **(call)** So a
  charged punch does not become a one-minute kill.
- **(call)** A puncture no longer "bleeds one class higher" for the drain.
  The spray class that drives the drops (`DRIP`, `SPURT`, `SPRAY`) stays as
  it is for the look; the bleed level is a second, separate value on the
  wound. Depth already makes a puncture worse: a point reaches nerve, lung
  and heart.
- A wound that grows (a new one merging into it, as today) takes the higher
  level.
- Levels are rates: level L drains `full ÷ bleed.empty_ms[L]` per
  millisecond (start 300 000, 60 000, 30 000, 15 000 ms; four knobs). Open
  wounds add up: a seep and a grave wound together empty a body in 50 s.
  **(call)** Size does not scale the rate within a level; it only tells a
  graze from a seep. One number per level keeps the owner's thresholds
  legible on the tuning panel.

### The heart

- **(owner, from the list)** A blade or point into the heart is no longer
  instant death: it is a level-4 wound (15 s). Only "total heart
  destruction" kills at once.
- **(call)** The heart rule becomes: dead at once when less than
  `HEART_ALIVE_PM` of the heart is present, lowered from 900 to 500 (more
  than half removed); any heart voxel removed opens the level-4 wound. This
  intentionally changes `a_point_or_blade_through_the_heart_kills` and the
  calibration rows that expect a heart thrust to kill outright; they are
  re-stated as "dead within the core time, or at once when more than half
  is gone". A crushed heart still does not kill at once (unchanged); it is
  an inner wound by the blunt rule above.
- The brain, the head coming off and the neck's own instant deaths are
  unchanged.

## 4. What blood loss does

**(owner)** Stages. **(call)** By how much blood is left (three knobs, as
thousandths of full):

| Stage | Blood left | With one neck wound | With one seep |
|---|---|---|---|
| fine | above `bleed.woozy_pm` 500 | first 15 s | first 2 min 30 |
| woozy | 500 to `bleed.out_pm` 200 | 15 s to 24 s | to 4 min |
| passed out | 200 to 0 | 24 s to 30 s | to 5 min |
| dead | 0 | 30 s | 5 min |

- **Fine:** no effect on what the body can do. **(call)** The skin pales
  continuously with blood lost (the browser mixes skin colour toward grey),
  on both bodies, so a fighter can read the other's state, and their own
  hands in first person, before anything else changes.
- **Woozy (call on each effect; all tuning values):** movement at
  `bleed.woozy_speed_pm` 700 of normal, no run and no dash; blows start with
  `bleed.woozy_blow_pm` 750 of their momentum; a guard holds
  `bleed.woozy_guard_pm` 700 of its load before it is knocked open; the
  body sways; for the player the view darkens and closes in from the edges,
  deepening as blood falls toward the passing-out line. This is a new
  screen effect: the eyes design's murk is a left and right split in the
  world, not a closing from the edges, and is not reused. The clone shows it by the sway, the slow
  step and the pallor.
- **Passed out:** not conscious, by the existing capability: the body
  crumples and lets go of what it holds, as an unconscious body does today.
  It keeps bleeding.
- **Dead:** not alive. The death is recorded with a new cause, bled out,
  naming the worst wound open at the time, its part and the weapon that
  made it (the player's death screen says, for example, "Bled out from a
  spear wound to the thigh").
- **(call)** Passing out from blood loss is the end: a body can only pass
  out with a wound open, only the body itself can wrap, so it does not
  wake; it dies when the blood is gone. The player sees today's
  unconscious screen (press R), then the death. The gift of returning
  blood is for a fighter who wraps in time. (A slower bleed while lying
  down, or the clone finishing a fallen player, are not built.)
- A woozy attacker's weaker blow is the only change to a strike's
  arithmetic. A body that is fine strikes exactly as today.

## 5. Bandage rolls

- **(owner)** Each fighter starts with three rolls, worn on the body, each
  a real item.
- **(call)** They sit on a belt at the hips: `bandage.start` 3 rolls at
  spawn and reset, in fixed places (left hip, right hip, small of the back,
  then front left, front right), up to `bandage.belt` 5. Drawn as small
  cream cylinders; the belt itself is a thin strap drawn only where a roll
  hangs. The belt rides the hips part.
- **(owner)** A roll can be dislodged or damaged. **(call)** A strike whose
  path passes through a roll's shape, on its way to the body or past it,
  hits the roll: a blunt contact knocks it off (it falls and tumbles as a
  loose item does today, and rests on the floor); an edged or piercing
  contact ruins it (it is gone; the browser may drop two scraps of cloth
  that are only drawn). A roll takes nothing off the blow and is not a
  clash: it is cloth.
- A roll leaves with the body it hangs on: when the hips part is freed in a
  piece, the rolls on it fall beside the piece as loose items.
- **(owner)** A roll on the floor can be picked up. **(call)** Hold `E`
  near it, as for a dropped weapon; it goes to the first free belt place.
  It needs one hand that can grasp and a free place; it does not touch what
  the hands hold. A dead or passed-out fighter's rolls stay on its belt:
  **(call)** `E` held beside the body takes one of them.
- Rolls are rows in the items table like weapons, of a new kind that is not
  a weapon: never on the rack, never held to strike.

## 6. Wrapping a wound

- **(call)** Hold the wrap key (section 14). The body takes a roll from the belt and wraps the
  **worst open wound it can reach**: highest bleed level, then largest.
  **(call)** A wound can be reached by any working hand except a hand on
  the same arm as the wound: with one hand left you cannot wrap that arm.
  Core wounds (level 4) cannot be wrapped at all.
- **(call)** It takes `bandage.wrap_ms` 2500 ms with two working hands and
  `bandage.one_hand_pm` 1600 thousandths of that (4 s) with one. A held
  weapon stays in its hand (tucked against the body in the wrapping pose);
  nothing is dropped.
- **(call)** While wrapping: no attack, no block, no run, dash or jump;
  walking at `bandage.walk_pm` 400 of normal. Pressing attack or block
  abandons the wrap.
- **(call)** Letting go of the key early wastes nothing: the roll is used only
  when the wrap completes. Any blow that lands on the wrapping body (it
  bruises, crushes or removes anything, or is stopped by its weapon)
  interrupts the wrap the same way.
- **(owner)** On completing, the wound's bleed level falls by one step: a
  seep is closed; a grave wound becomes a seep; a neck slice becomes a
  grave wound (30 s to 1 min). Holding it again wraps the worst wound
  again, which may be the same one. A stump takes two rolls to close, a
  neck three.
- **(call)** An inner wound is wrapped the same way (a tight binding).
- A tied bandage is drawn on the body: a cream band around the part at the
  wound's row (around the trunk for a trunk wound), one band per roll,
  staining red over a still-bleeding wound.
- **(owner)** A tied bandage can be damaged. **(call)** A later edged or
  piercing blow that removes a voxel under a band cuts every band on that
  wound: its level returns to what it was unwrapped (and the new cut merges
  into it by today's rule). A blunt blow does not cut a band.
- **(owner)** With no open wound left (every wound at level 0), blood
  returns at `bleed.refill_ms` 240 000 ms for a whole body: a fighter at
  the woozy line is clear of it at once and full again in two minutes.
  Returning stops the moment any wound bleeds again.
- A drained wound still drips for the look as today; a closed one stops
  dropping blood.

## 7. The clone

- It bleeds, pales, goes woozy, passes out and dies by the same rules and
  the same server code as the player.
- **(owner)** A simple rule from the start. **(call)** In the mind
  (`mind.js`), above its attack choice: when it has a reachable wound at
  level 2 or worse, or is woozy with any reachable open wound, and it has a
  roll and a working hand, it wants to wrap. If the player is nearer than
  `clone.wrap_range_mm` (start 3000) it backs away from the player, keeping
  off the walls (the mind has no retreat today; the passive clone's old
  evade in `Clone.step` is the model), and wraps once the distance is
  open; a blow interrupts it and it fights again for
  `clone.wrap_retry_ms` (start 2000) before it tries again. It wraps by the
  same request, pose and timing as the player.
- It does not pick rolls up and does not take the player's. 3E replaces
  the rule with judgment.
- Test aids: **(call)** a key (the builder picks a free one) makes the
  clone wrap now if it can; `P` (passive) stops it wrapping by itself.

## 8. How it is built

**(call)** Approaches considered:
1. **Blood worked out from the time passed (picked).** A body stores its
   blood, the moment it was last settled, and its stage. A `settle` step
   drains (or refills) for the time since, from the wounds' levels, and
   writes the new stage; it runs first in every transaction that touches
   the body (strike, wrap, pick-up, swap, guard) and in a small `pulse`
   message the browser sends about four times a second while any body has
   an open wound or is short of blood. It is the idea behind the guard's
   load (worked out when read), taken further: the guard has no settle
   step, stored stage or capability. It needs no clock in the server and
   no second writer.
2. A ticking thread on the server. Nothing ticks today; it would add a
   writer racing the strike.
3. The browser tracks blood and reports stages. It would put a death rule
   in the browser, which no other death is.

Consequences of the pick
- Views cannot read the clock, so the stage is **stored** (written by
  `settle`) and the capabilities read it: dead by blood must switch off
  alive, conscious, both grasps and both stands (six, as the organ
  conditions do today); passed out switches off conscious only, and the
  body lets go because it is not conscious, as a body with half a brain
  does today. Both bodies need the
  blood row from spawn and reset, or every capability reads false. Woozy
  is a stored stage the strike and the guard read.
- A body can now pass out or die outside a strike. Letting go of what is
  held and writing the death happen only inside the strike today; `settle`
  must do both, and the death record needs the wound's part.
- Inside one transaction the capabilities read are those from before it,
  so a stage settled at the top of a strike is not seen by that strike's
  capability checks unless the builder passes it along.
- The wound cap (`blood.max_wounds`, 16) drops the smallest wound first
  today. It must drop closed wounds first, then the lowest bleed level,
  and never a core wound.
- The server judges all times on its own clock at arrival, as it does the
  charge and the guard.
- **(call)** One settle step counts at most `bleed.max_step_ms` (start
  1000): time during which no browser was pulsing does not drain. Closing
  the tab pauses the bleeding; an honest browser is assumed, as everywhere
  else.
- The wrap: a `wrap` request stamps its start on the body; a second request
  on completing is accepted only if the server's clock agrees the time has
  passed, the body can still do it, and no blow landed since (a strike that
  lands on a body clears its wrap). The server picks the wound and the
  roll; the reply names both so the browser can draw the band.
- Stored, new: blood per body (amount, settled-at, stage); on a wound its
  bleed level as made, how many rolls are tied on it, whether it is inner,
  and what made it (for the death's words); belt places for roll items; the
  wrap in progress. This bumps the stored format.
- A roll's shape for the strike is placed from the hips' pose, the way 3B
  places a held weapon (`wield.rs`), and tested the way a weapon is met;
  the browser's contact test learns the rolls too, so a blow that only
  clips a roll still sends a strike.
- All new numbers are tuning values (`bleed.*`, `bandage.*`, `clone.wrap_*`)
  except `HEART_ALIVE_PM`, which stays a constant because a view reads it.

## 9. Two builds, each played before the next

**(call)**

1. **Bleeding.** Blood, bleed levels, inner wounds, the heart rule, settle
   and pulse, the stages and what they do to both bodies, pallor, the
   closing view, death by bleeding and its words. Playable alone: every
   deep wound is now a clock, with no way to stop it. Test aid: a key that
   prints nothing but sets the player's blood to just above each line, to
   judge the woozy view without waiting.
2. **Bandages.** The rolls and belt, hits on rolls, picking up, the wrap,
   bands and cutting them, blood returning, the clone's rule.

## 10. What this needs, and where it sits

- **Needs from stage 3:** only 3B (the guard, for the woozy guard factor;
  the weapon-placing code as the model for placing rolls). It does not need
  3C, 3D or 3E, so it can be built straight after 3B.
- **What it should not make harder:** 3C's stamina (wooziness stays a
  separate thing; 3C may later let it slow stamina's return); 3D's
  per-hand wielding (wrapping asks only "which hands work", and the belt is
  not a hand); 3E (the clone's wrap rule is one block in the mind that 3E
  replaces).
- **For the later ideas:** armour changes which wounds open, not this rule.
  An arrow left in a wound (projectiles) can be a wound whose level rises
  when the arrow is pulled; nothing here prevents it.
- **Proposed place in the order:** first of the four later ideas, built
  after 3B and before or alongside 3C at the owner's choice.

## 11. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or the
  clock; one transaction per request. The server is the authority for
  blood, stages, wraps, rolls and deaths.
- Client: plain JS, WebGL2, no libraries, no build step.
- One rule for both bodies.
- A blow's carving is unchanged; `a_sword_strike_is_unchanged` and the
  recorded fixtures stay as they are. That pin also fingerprints the wound
  and piece rows its strikes make: new fields are safe, but its strikes
  must make no extra wound row (an inner wound) and no extra item (a roll
  knocked off). If one would, the builder stops with the evidence and the
  owner rules.
- Tests that change on purpose, approved with this design: those pinning
  instant death by a heart thrust (in `strike.rs`, `caps.rs` and the
  client's mortal test, and the heart calibration row), and the counting
  pins (the wounds frame, the spawn items, the number of knobs).
- Works in all three views. No indicator, meter or text.
- Pure logic (the level of a wound, settle, the stages, which wound a wrap
  takes, what a roll hit does, the clone's wish to wrap) is tested with
  `cargo test` / `node --test`.

## 12. Left to the builder

- Names, the wire format, how a wound remembers what made it.
- The exact shapes and places of rolls and bands; the wrapping pose.
- How pallor, sway and the closing view are drawn, within section 4.
- How the browser's pulse is paced.
- The seed values not given, and calibration: the table in section 3 must
  hold on the real body (a light sword cut to the forearm is a seep or a
  graze; a severed forearm is grave; a sword into the neck is a neck wound;
  a spear through the heart is core; a mace that breaks the shin through
  is an inner grave wound; a glove blow is never above a seep).

## 13. Done means

- A graze costs nothing. A deep limb cut left alone kills in about five
  minutes, a stump in about one, a neck slice in about thirty seconds, a
  heart thrust in about fifteen; two wounds together kill sooner than
  either.
- A bleeding fighter pales, then goes woozy (slower, weaker, the view
  closing), then passes out, then dies, with nothing on screen but the
  body and the view.
- Three rolls hang on each fighter's hips. A mace across the hip knocks one
  to the floor; a sword across it ruins one; a roll on the floor can be
  picked up.
- Holding the wrap key wraps the worst wound in a few seconds, with a band left on
  the body; it cannot be done while attacking or blocking; a blow
  interrupts it; one hand is slower than two; no hand cannot.
- A wrapped stump still seeps and a second roll closes it; a cut through a
  band reopens the wound.
- With everything closed, a woozy fighter recovers.
- The wounded clone backs off and wraps when given room, and cannot when
  pressed.
- A fighter who is not bleeding fights exactly as today.

## 14. What the builder check found, and the calls made on it

The check read the code against this document
(`.superpowers/sdd/2026-11-15-later-ideas/builder-check-bleeding.md`, with
file:line). Its corrections are folded in above. The calls made on it
**(call)**:

- **The key.** `B` is the clone's test guard since 3B-2, `T` is wanted by 3C
  (the clone's test dash), and 3D wants `X` (the heavy modifier) and `Z`
  (the left hand, for browsers that cannot lock the pointer). The wrap key
  is therefore fixed when the bandages build is planned, from what is free
  then; a number key under the left hand is the first candidate (the rack
  replaced the number keys the first design gave to weapons).
- **Waking** from a blood-loss faint was unreachable by this design's own
  rules and is dropped (section 4).
- **Crushed organs** bleed as crushed muscle does (section 3).
- **A cut through the trunk** is told from a shoulder or hip-joint cut by
  what the freed piece holds (section 3).
- **Picking a roll up** is a new request, not the weapon swap: `E` cannot
  target a non-weapon item or a body today. Rolls are items with a belt
  place, part of the spawn items, and refused by the swap.
- **The base.** The server code this touches is the same on `stage-3b`'s
  tip; the client there is ahead (the guard line) and the parry is not
  built. The plan is written against `main` once 3B is merged; its first
  task refreshes every reference.
- **With 3C.** 3C's design gives each body "wind", with one multiplier on a
  blow's start and on the guard, and says blood loss may lower wind's
  capacity. If 3C is built first, wooziness lowers that capacity in place
  of `bleed.woozy_blow_pm` and `bleed.woozy_guard_pm`; if bleeding is built
  first, 3C absorbs those two knobs. Either way a fine, rested body strikes
  exactly as today.

Refined while planning build 1 (`docs/superpowers/plans/2026-11-15-bleeding-1-blood-and-stages.md`,
its "Calls made while planning") **(call)**:

- A cut face is a grave wound only when what came off holds bone (a limb or
  part of one). A sliced-off chip of flesh is a graze or a seep by its size;
  section 3's table read literally would make every chip a one-minute wound.
  Whether a lost finger (skin only, no bone in this body) should be a
  one-minute wound is left for the owner's eye after build 1.
- Settle runs in the strike and the pulse. Swap, grip and guard read the
  stage as last settled, at most one pulse old.
- Build 1 has no refill; blood returning arrives with the bandages.
- Test aid keys in build 1: `N` sets the player's blood near each line, `M`
  the clone's.
