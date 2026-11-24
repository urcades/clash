# Blood, pain and the insides: design

2026-11-21. Backlog project 5. Status: approved by the owner 2026-11-21.

It revises `2026-11-15-bleeding-and-bandages-design.md` (owner-approved
2026-11-15, never built). Where the two differ, this document wins; where this
document is silent, the 2026-11-15 design's sections 5 and 6 (the rolls and
the wrap) stand. The Dwarf Fortress research
(`2026-11-16-dwarf-fortress-research.md`) supplied proposals 1 to 3.

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices, for the owner to check. Everything else
is left to the builder.

## Why

Today blood is only a look. A wound throws drops that fade over about 14 s to
a drip that never stops; no body has a blood pool, nobody bleeds to death,
and a hit hurts nothing short of breaking or killing a part. A heart thrust
kills at once. In the owner's words, the fighters are effectively undead:
they shamble on through lost arms and near-bisections and die only when a
critical organ goes.

The owner, 2026-11-21:

- On what bleeding is for: the clock "is maybe the most material way to make
  bleeding out a very real mechanic that needs to be worked through in
  combat."
- On the feel: "I kind of want battles to feel just very dangerous and very
  viscerally, as though a single mistake can end in death". The model is
  Bushido Blade, "where most fights are really a matter of positioning and
  footwork and dodging, and fights can easily be ended in a single stroke".
- "I'd like for damage that is kind of serious to actually be serious. So any
  kind of severed major limb basically equates to a severed artery. So
  bleeding out is something that probably happens relatively quickly."
- "Surface cuts or slashes probably shouldn't be game ending, but should ...
  basically set a timer on what would otherwise be kind of like an indefinite
  fight."
- "getting cut in half or having your head cut off or being bisected or having
  like a thigh kind of completely cut through should render as pretty quick
  bleed outs, more or less like equating to instant death."
- On adrenaline: "even, you know, cuts to the neck allow you a few seconds of
  maybe brutal retribution. Maybe somehow there's like an adrenaline dynamic
  that is increased when serious damage or cuts are made to the body, almost
  as though we can model kind of like last-ditch efforts to finish a fight."
- "we should also remember this is a game ... We'll have to maybe do some play
  tests and some run-throughs just to make sure that the game is actually
  enjoyable to play."
- On creatures: undead "can't really be killed unless any of the critical
  organs are destroyed"; a slime "doesn't really have internal systems, it
  doesn't really bleed out in any meaningful way"; "skeleton-type creatures
  have no blood at all, so ... blood shouldn't necessarily be a limiter to
  what is considered alive versus dead"; consider "creatures that have much
  larger mass, like giants or dragons", and "what caustic blood might look
  like for certain creatures".
- On organs: "if you cut open a stomach, that usually is a bad sign. I think
  characters in Dwarf Fortress vomit if you hit the stomach or any kind of the
  intestinal or gastrointestinal system."
- On healing: the heal after each kill "is really meant as to not really be
  like a fundamental game mechanic, but ... more of a debug arena style
  mechanic ... So we should really consider that more of a stub or kind of a
  debug mechanic". "the bandage system as described is going to be the one
  that we maybe maintain moving forward as a ways of healing, both in terms of
  just patching up surface wounds, but also wrapping up stumps to the best of
  a player's ability." Magic and potions that regrow limbs are for the future.

Earlier rulings this keeps:

- 2026-11-15: wrapping is "an action that would need to be addressed in
  combat"; bandages are few, physical, on the body, and can be "dislodged or
  damaged or picked up"; "a very light healing mechanic is a small gift in an
  otherwise brutal game"; no meter.
- 2026-11-18: bleeding is grounded in Dwarf Fortress, by tissue: "I actually
  really, really love the idea of somehow actually wiring up physical voxel
  arteries that do run throughout the body, even if they're highly
  simplified"; anatomy differs by creature ("giants have different artery
  systems or bone systems").
- 2026-11-18: pain interests the owner; it feeds the cowering and pleading
  clone, a stagger "applied to like physical damage, or if you like cut into a
  bone", and the voice ("labored breathing or yelping or yelling").

## The one idea

**Serious damage is serious, and it is still a fight.** A deep wound starts a
clock you can see on the body; the worst wounds give a few seconds of
adrenaline to finish what was started; a bandage, bought with seconds of
exposure, is the only cure. What a body bleeds, feels and dies of is data on
the body, so a creature can bleed differently or not at all.

## Goals

- Each body has one blood pool, its size from the body's mass. Open wounds
  drain it by the tissues they opened; real artery voxels run through the
  body where a weapon can find them.
- The clocks below are what one wound alone does, and they feel brutal.
- Blood loss shows in stages on the body (pale, woozy, faint, dead), never on a
  meter.
- Bandage rolls on a belt are the canon cure; wrapping costs seconds with the
  guard down.
- Pain is one signal per body. A sharp spike flinches; pain that builds wears
  the fighter down; grit sets the threshold.
- Adrenaline after a serious wound: a short surge, then a crash. On a mortal
  wound the surge is also the grace period before the body drops.
- Organs that change the fight: stomach and intestines retch, liver and spleen
  bleed hard, both lungs or a high spinal cut suffocate.
- One rule for both bodies. The clone bleeds, hurts, surges and wraps.
- Blood, pain and death are body data with clear hooks for the creatures
  project, proved by an undead switch.

## Non-goals

- Creatures (project 8): skeletons, slimes, giants, dragons, caustic blood.
  Only their hooks and notes are built here, and the undead switch.
- Other healing: magic, potions, regrowing limbs, healing over time or by
  rest. **(owner)** For the future.
- Pressing a hand to a wound. Offered, not chosen; kept as an alternative.
- The clone playing the clock (patient when you bleed, pressing when it
  does). **(owner)** Picked the simpler clone; this waits for project 9.
- A per-fighter report or log (project 11).
- Fire, cauterising, stitches, infection, a general inventory.

## Anti-goals

- Any meter, number, icon or text for blood, pain or adrenaline, for either
  body. The body, the view and the sound show them.
- A hidden hit-point total. No blow subtracts blood directly: only open wounds
  drain it, over time.
- Pain knocking a fighter out on its own. **(owner)** Flinch and wear only.
- A body that is not bleeding and not hurt fighting differently from today.

## Constraints

- Server: Rust, fold3 (never modified); no floats stored; views cannot read
  tuning or the clock; one transaction per request. The server is the
  authority for blood, stages, wraps, rolls, pain that changes a strike, and
  deaths.
- Client: plain JS, WebGL2, no libraries, no build step.
- New numbers are tuning knobs or body data, not constants, unless a view
  reads them.
- **(owner)** The pinned strikes may be re-recorded once the arteries go in;
  the builder shows the owner what moved first.
- Healing after each kill stays as it is, marked in code and docs as the test
  arena's stub, not a game rule.

## Design

### The clocks

**(owner, "a good starting point")** One wound alone, no bandage, until
death:

| Wound | Time to death |
|---|---|
| Skin or fat only (a scratch) | never |
| Cut into muscle (a surface slash) | 2 to 3 min if it did not clot; one usually clots first |
| Opened artery in an arm, or an arm or hand cut off | about 30 s |
| Opened thigh artery, or a leg cut off | about 15 s |
| Neck cut open | about 10 s |
| Heart pierced | a few seconds: adrenaline, then down |
| Head off, cut in half, heart destroyed | instant |

- **(owner)** A surface slash "should clot": one left alone closes by itself
  before it kills; several stacked up drain faster than they clot and can bleed
  a fighter out. That is the timer on an endless fight.
- **(owner)** "severe blunt blows should definitely prompt internal bleeding":
  a bone broken through or flesh burst beside an artery can open it inside,
  the artery's clock with no spray (see Blood).
- Wounds add up: drains sum, so two serious wounds go faster than either.
- The times are for the default body. A heavier body has more blood and lasts
  longer; an emaciated one less.
- The table holds on the real body after calibration (as section 12 of the
  2026-11-15 design asked of its own).

### Blood

- **(call)** Each body has one blood amount, full at spawn, at R and at the
  re-form after a kill (the stub). Its capacity is counted from the body's
  mass at spawn (frame, muscle and fat), so constitution is mass and needs no
  figure of its own.
- **(call)** Bleeding is by tissue. Each wound drains at a rate set by what it
  opened: a per-tissue vascular value times the voxels opened, in the Dwarf
  Fortress way (skin barely, fat a little, muscle steadily; lung, liver and
  heart heavily), plus a large fixed rate for every artery it opened. The
  values are per-tissue tuning rows, calibrated so the table above holds.
- **(call)** A cut face left by a freed part bleeds by what the face shows,
  which for a limb always includes its artery: "a severed major limb equates
  to a severed artery" falls out of the layout.
- **(call)** Blunt damage bleeds inside: a limb broken through, or crushed or
  burst flesh, opens an inner wound by the same tissue rule, with no spray.
  The bruise over it darkens and spreads. **(owner)** A severe blow opens an
  artery inside: when a bone broken through or burst flesh lies against an
  artery, its voxels there count as opened, at the artery's rate. **(call)**
  Fists and gloves never open an artery. (From the 2026-11-15 design, recast
  by tissue.)
- **(call)** The bleed is worked out from the time passed (the 2026-11-15
  design's section 8, approach 1): a `settle` step drains for the time since,
  in the strike and in a small pulse the browser sends while any body bleeds
  (not in the high-rate movement messages). No server thread. One settle
  counts at most a second: closing the tab pauses the bleeding.
- A wound records which body and which weapon made it, for the bled-out
  death's words.
- The wound cap never evicts an artery or core wound; closed wounds go first.
- **(call)** The drops in the air follow the drain: a wound's drops come from
  its real rate, not a fade over 14 s. An opened artery spurts in pulses; a
  closed wound stops dropping.

### The arteries

- **(owner)** Real artery voxels, a new tissue, simplified.
- **(call)** The layout, beside the bone with the nerve:
  - neck: one up each side;
  - trunk: one main trunk from the heart down through the torso, splitting at
    the hips;
  - legs: one down the inside of each thigh, thinning below the knee to the
    ankle;
  - arms: one down each upper arm, thinning through the forearm to the wrist.
- **(call)** They reach the wrist and the ankle so that a hand, forearm, shin
  or foot cut off shows an artery in its face, as the clocks table asks (a
  hand off is about 30 s). The thinner run bleeds less than the upper one.
- **(call)** An artery voxel relabels a muscle cell and keeps Muscle's material
  and density: carving, weight and the clash are unchanged, and no chain
  forces extra cells solid. So only tissue digests move (the builder check,
  below, lists them).
- The layout is body data (the creature hook): a giant, a dragon or an undead
  can carry its own.
- **(owner)** Adding them changes every body's voxels. The pinned sword
  strike, the recorded strike lines and the fixtures recorded from them may be
  re-recorded; the builder shows what moved first.

### Stages

**(call)** By blood left, in thousandths of full (starting values, tuning):

| Stage | Blood left | What shows |
|---|---|---|
| fine | above 600 | the skin pales continuously with blood lost |
| woozy | 600 to 250 | slower, no run or dash, wind's capacity lowered, the body sways; for the player the view darkens and closes from the edges |
| faint | 250 to 0 | not conscious: the body crumples and lets go, and goes on bleeding |
| dead | 0 | a new cause, bled out, naming the worst wound, its part and the weapon |

- Woozy lowers wind's capacity in place of the 2026-11-15 design's separate
  blow and guard knobs (wind already scales both). Wind is kept by the
  browser, so this is browser work, bounded by the server as wind is today.
- **(call)** Faint and dead are stored as a `down` row present only when true;
  the capability views read it as they read a lost organ. A body with no row
  is unchanged, and woozy needs no view.
- Faints and deaths now happen outside a strike: the browser shows them
  without a blow, and the clone's bled death starts the respawn as any death.
- **(call)** A faint from blood loss does not wake: with a wound open no one
  can wrap it. The other fighter can finish a fainted body with a finishing
  blow, as any downed body.
- **(call)** A heart thrust is no longer instant (the 2026-11-15 rule): dead at
  once only when more than half the heart is gone; any heart voxel removed is
  the fastest clock. One heart limit for every body, undead included (a view
  cannot read a per-body setting).
- **(call)** "Instant" means a death in the strike, not a fast drain (no blow
  subtracts blood): head off and the organ deaths as today, plus a new cause,
  **cut in half**, when a cut frees the hips or the lower trunk. None of these
  gets a surge.

### Adrenaline

- **(owner)** Both a surge and a grace period.
- **(call)** A serious wound starts the surge: an artery, the neck, a cut that
  frees a limb or part of one, a bone broken through, a heart or lung opened.
  Not the instant deaths above.
  For a few seconds (starting at 6) the body pushes and moves as if fresh:
  pain's wear and the woozy stage are held off, and its arm's push and the
  legs' drive are raised a little (starting at 15 %). Then the crash: wind
  drops to its floor and recovers slowly for a while.
- **(call)** Grace: while the surge lasts, a body does not faint from blood
  loss. If its blood runs out during the surge it drops when the surge ends.
  So a neck wound gives a few seconds of retribution, then the collapse.
- **(call)** It shows through the body and the sound, never a meter: a faster
  heartbeat and a sharper breath for the player, a quicker, rougher gait and
  a voice that roars rather than screams for either body. The builder picks
  the exact signs.
- **(call)** A second serious wound during a surge does not stack it; one
  after the crash starts a new one.

### Pain

- **(owner)** Flinch and wear; pain never knocks out on its own.
- **(call)** One pain level per body, raised by each blow by what it did:
  per-tissue pain values (bone most), times what was cut, crushed or broken.
  Wounds that stay open keep a low ache. It fades with time and drops when a
  wound is bandaged.
- **Flinch:** a blow whose pain is past a threshold breaks the struck body's
  windup with a short stagger, the parry's knock-back reused. Bone bitten or
  broken always flinches. It does not reuse the parry's "opened" state, which
  also makes the next blow taken deeper.
- A body in no pain multiplies by exactly 1000 wherever pain enters the
  arithmetic, so the clash and weight pins hold.
- **Wear:** pain past grit's threshold weakens the grip (a held weapon is
  knocked aside more easily), lowers the arm's push, shakes the aim (the
  player's view and the clone's targeting), and slows recovery from a swing.
  It grows with pain above the threshold.
- **(call)** Pain replaces the stand-ins: the sound's strain (heartbeat,
  muffling, screams, laboured breath; today voxels lost, capabilities and
  wind) and the clone's "how hurt" figure (today capabilities, breaks and
  wound sizes fading over 14 s) read pain and blood instead.
- Adrenaline holds the wear off, not the flinch.

### Organs

**(owner, "it all looks good")**

| Organ | When it is hit |
|---|---|
| Stomach (new, from the gut) | Retching: the body doubles over for a moment, cannot attack or guard, and vomits; it comes back in waves while the wound is open |
| Intestines (new, from the gut) | Retching as above, more slowly; a deep belly cut can spill them (a look, and something to wrap) |
| Liver (new, from the gut) | A heavy bleeder; no other effect |
| Spleen (new) | A heavy bleeder, smaller |
| Lungs (exist) | Wind's capacity follows the share of lung left, as today; both lungs gone: suffocation, collapse and death in seconds |
| Spinal cord (exists) | A cut high in the neck now stops the breathing: suffocation, as above |
| Kidneys, pancreas | Left out |

- **(call)** Retching ignores adrenaline.
- Today there is one lung tissue for both sides. "Both lungs gone" needs a
  left and right, by the voxel's side or by two tissues as the eyes have; the
  builder picks.
- **(call)** The four new organs are carved only out of today's gut cells and
  keep the gut's material and density, so carving and weight are unchanged.
  The liver and spleen are one-sided (today's gut shape is mirrored).
- Retching and suffocation are refusals the server checks, as it checks a
  winded or opened body today.
- **(call)** Suffocation is a short clock of its own (starting at 8 s to
  faint, 15 s to death), not blood loss; the grace of a surge applies to it
  as to blood.

### Bandages

**(owner)** The canon cure: the 2026-11-15 design's sections 5 and 6, with
these changes:

- **(owner, 2026-11-23)** The wrap key is O: hold O to wrap.
- **(call)** The belt's places sit clear of sheathed items: a hip item hangs at
  the left hip and a long item or shield on the back, so the 2026-11-15
  design's left-hip place moves.
- Rolls are a new item kind the swap refuses.
- A wrap lowers a wound's drain a step at a time: one roll closes a muscle
  wound, two close a limb artery or a stump, three a neck. Core wounds (heart)
  cannot be wrapped.
- A wrap lowers pain a little. With every wound closed, blood slowly returns
  (2026-11-15's refill).
- **Clotting**, below, closes small wounds on its own; arteries, the neck and
  stumps never clot.
- **(owner)** The clone wraps when it can: with a bad wound and a roll left it
  backs off to make space and wraps; a blow interrupts it and it tries again
  later. It lives in the clone's mind stack (`gear.js` or a new layer), not
  `mind.js`.

### Stats

**(owner, "a good start")**

- **Blood volume** comes from mass; no figure.
- **Clotting**, a figure: muscle wounds slow and close by themselves, faster
  with more clotting. **(owner)** At an ordinary figure one surface slash
  clots before it kills; arteries, the neck and stumps never clot.
- **Grit**, a figure: the pain past which the wear starts. It grows through
  use (pain taken and survived), as muscle does.
- Both are invisible, rolled within bounds for each opponent, ordinary for the
  player's named bodies, shown and settable in the ` menu.

### Creature hooks and the undead switch

- **(owner)** The undead switch: an option in the body chooser or the ` menu,
  for either fighter. An undead body bleeds but never faints or dies of it,
  feels no pain, gets no adrenaline, and dies only when the brain or heart is
  destroyed, exactly as today's fighters play.
- **(owner)** "we should be sure to provide good notes/comments/hooks for the
  later creature project." Each body's profile carries, as data:
  - whether it has blood, its colour, and how much per kilogram;
  - what running out does: die, nothing, or a later rule;
  - whether it feels pain, and its pain values per tissue;
  - whether it gets adrenaline;
  - its artery layout and its organs.
- Today there is no body profile: anatomy is constants (`sculpt.rs`). The
  builder adds the smallest profile these hooks need, starting with the undead
  flag, and comments where each later value would go.
- **(call)** An undead body neither retches nor suffocates.
- **(call)** A short section in this design's "what was built" and a comment at
  each hook name what a skeleton (no blood), a slime (no insides), a giant
  (mass), a dragon and caustic blood would set.

### Healing after a kill

- **(owner)** A test-arena stub, kept as it is: after each kill the body
  re-forms, cut flesh grows back as scar, and wounds close. With blood, the
  re-form also refills the blood and clears pain. It is marked as the stub in
  code and docs.
- **(call)** Blood is refilled at every spawn, R and respawn, in a life or not.
- **(call)** The stub also stops a stump bleeding: the limb stays lost, but its
  face no longer drains. Otherwise a fighter with a stump bleeds out right
  after every kill and the arena cannot be played through.

## Build, in playable slices

**(owner)** In this order, each played on 8095 before the next:

1. **Blood and the clock.** The pool, the arteries and bleeding by tissue, the
   stages, death by bleeding and its words, the heart rule, drops from the real
   drain, the undead switch, and re-recording the pins (after showing the owner
   what moved). Test aid: a key or ` entry that sets the player's blood near
   each stage line.
2. **Bandages.** The belt and rolls, hits on rolls, picking up, the wrap,
   cutting a band, blood returning, clotting, the clone wrapping.
3. **Pain and adrenaline.** The pain signal, the flinch, the wear, grit and its
   growth, the surge, the crash and the grace; the sound and the clone's hurt
   moved onto pain and blood.
4. **The organs.** Stomach, intestines, liver and spleen from the gut;
   retching; suffocation from both lungs or a high spinal cut.

## Left to the builder

- Names, the wire format, stored rows and the format bump.
- The vascular and pain values per tissue, calibrated to the clocks.
- How pallor, sway, the closing view, retching and the surge are drawn and
  heard, within the sections above.
- The exact artery voxels, within the layout.
- Where the undead switch lives (chooser or ` menu).

## Calls made here, for the owner to check

1. Constitution is the body's mass; no figure.
2. Stages: woozy below 60 % of blood, faint below 25 %.
3. A faint from blood loss does not wake; the other fighter can finish it.
4. The surge lasts about 6 s and raises push and drive by about 15 %; the
   crash takes wind to its floor.
5. What counts as serious enough to start a surge (the list under Adrenaline).
6. Retching ignores adrenaline.
7. Suffocation as its own short clock (about 8 s to faint, 15 s to death).
8. Pain replaces the sound's strain and the clone's "how hurt" count.
9. Fists and gloves never open an artery.
10. The re-form after a kill refills blood and clears pain, and stops a
    stump bleeding (the stub).
11. Arteries run to the wrist and ankle, thinner below the elbow and knee.
12. "Cut in half" is a new instant death in the strike; instant deaths get no
    surge.
13. One heart limit for every body, undead included.
14. An undead body neither retches nor suffocates.

## What the builder check found

A fresh agent read this design against the code on 2026-11-21. Its
corrections are folded in above: the free keys (M is mute), what the clone's
hurt figure reads, one lung tissue for both sides, the bisection as its own
cause, artery voxels as relabelled muscle, the organs carved from the gut,
one heart limit, the `down` row, settling only in the strike and the pulse,
wounds recording who made them, the refill at every spawn, and the belt
clear of the sheaths.

What moves when the arteries go in, for the owner's approval (given): the
default-body digest (`voxels.rs` `the_default_build_is_todays_body`),
`game/client/test/fixtures/clone.bin` (read by 23 client tests and tools),
`wounds.rs` `what_bleeds`, the heart tests (`caps.rs`, `strike.rs` and the
heart calibration row), the wound-limit test, the version pins, and the
knob counts. Because an artery keeps Muscle's material, the sword scenes,
`replies-before-3d3.json`, the clash, guard, parry, shield, weight and wind
lines and the strike digests are expected to hold. New tissues are appended
after the last one, since the wire and the browser index tissues by position.

Other costs the builder will meet: two browser copies of today's 14 s fade
(`blood.fade_ms`, `feet.js`), the duel simulator knowing nothing of blood or
wrapping, the two new figures rippling through every five-figure list and
the `figures` frame, and a hard-coded tissue bound in `build.rs` that must
become `Tissue::LAST` or arteries drop out of the weight.

The earlier build-1 plan (`2026-11-15-bleeding-1-blood-and-stages.md`) is
replaced by a plan written against this design.

## What was built

### Slice 1, blood and the clock (branch `blood`)

- **Arteries.** `Tissue::Artery`, appended after `EyeRight`, relabels
  only Muscle cells along the runs in `sculpt.rs` (`TRUNK_ARTERY` and the
  rest), laid by `voxels::lay_arteries`; Muscle's material, density and
  crushed-holds rule. Default body: 236 artery voxels (neck 28, torso 12,
  each upper arm 23, forearm 3, hand 1, leg 70, foot 1). An artery draws
  as muscle for now: its own colour would move the pinned look in
  `bruise.test.mjs`.
- **A limb's stump bleeds by rule (owner, 2026-11-21).** The forearm and
  the wrist are mostly bone and nerve, so their run has gaps. A cut that
  frees a hand, forearm, upper arm, foot or leg part (a freed group that
  holds bone) leaves a face that drains at least that limb's artery rate,
  whether or not it shows artery voxels. Artery voxels still decide
  partial cuts.
- **The trunk's run has a gap through the gut (accepted).** Below about
  1180 mm the midline is all gut, which the run passes without
  relabelling; the gut bleeds heavily by its own vascular value, and a cut
  that frees the hips or the lower trunk is "cut in half", an instant
  death.
- **The pool and the clock.** `blood.rs`: 75 ml/kg of the build's weight
  (5.75 l on the default body), full at every spawn, `R` and respawn;
  settled at the top of every strike and by the browser's `pulse` (about
  four a second while a living body bleeds; at most a second a step).
  Faint and dead are a `down` row; a faint does not wake. A bled-out death
  names the worst wound's weapon and part ("Bled out from a spear wound to
  the leg"; a blunt one is a "blow"). "Cut in half" is a death in the
  strike when a piece holds more than half the hips or the torso (the body
  keeps its root, the hips, so a waist cut frees the torso and the head).
- **Bleeding by tissue.** `bleed.*` knobs: muscle, nerve 6.5 ml/s a voxel,
  lung 8, gut 6, brain 2.5; skin, fat and bone none; the heart a flat
  1.4 l/s once any heart voxel is opened; artery runs neck and trunk 520,
  upper arm 170, forearm and hand 160, thigh 250, shin and foot 180 ml/s.
  Blunt: crushed flesh bleeds inside at `bleed.crush_pm` (300) of its cut
  rate; a blow that breaks the bone through or bursts flesh opens the
  part's artery inside, never fists or gloves.
- **Clocks measured** (`strike::print_clocks`, default body, one wound
  alone, to death; faint at about three quarters of it): upper arm off
  24 s, forearm off 32 s, hand off 35 s, thigh cut through 15 s, shin cut
  through 20 s, spear into the thigh's artery 18 s, spear into the neck's
  artery 10.5 s, spear into the heart 4 s, a dagger poke into thigh muscle
  (5 voxels) 3 min. `the_clocks_roughly_hold` keeps them in bands. A
  surface slash never clots yet (slice 2).
- **The heart.** `HEART_ALIVE_PM` 500: dead at once only past half the
  heart. The four reply pins this moved (the clone keeps its weapon) were
  re-recorded on the owner's word.
- **The browser.** `stage.js`: pallor from blood lost on both bodies;
  woozy (below 600 thousandths) lowers the wind store, takes away run,
  dash and jump and slows the walk (both bodies), sways the player's
  first-person view and closes it from the edges. Drops follow each
  wound's real drain (pulsing from an artery; none from a closed or inner
  wound). The ` menu has an undead switch per body and the player's blood
  test aid (full, woozy line, woozy, faint line, faint).
- **The test arena's stub.** At the clone's respawn the killer's blood is
  full again and every wound it has stops draining, a stump's included
  (`blood::stub_heal`, marked in code).
- **Not built here:** the clone's sway (only its pace and dash change),
  clotting and bandages (slice 2), pain and adrenaline (slice 3; so no
  grace), the organs (slice 4). An artery draws as muscle (its own colour
  would move the pinned look in `bruise.test.mjs`).

### Slice 2, bandages (branch `blood`)

- **The belt.** Rolls are items of id `roll` at `Place::Belt { body, slot }`
  (no `weapons` row: the swap refuses them; `pick` puts one from the floor
  on the belt), three at every spawn, `R` and respawn, up to five: right
  hip, front right, front left, small of the back, back right, clear of the
  sheaths. The browser draws them (`belt.js`), a little out from the skin.
  A dead clone's rolls fall beside its corpse. Format 48.
- **Hits on rolls.** A blow that touches the hips within three voxels of a
  slot hits that roll: blunt knocks it to the floor, edged or piercing
  ruins it (judged from the blow's own effects; a blade passing a roll
  without touching the body misses it). The knocked-off roll joins the
  strike's pieces; the reply pins it moved were re-recorded on the owner's
  word.
- **The wrap.** Hold O (owner): `wrap`, then `wrap-done` once
  `bandage.wrap_ms` (2.5 s; ×1.6 one-handed) has passed on the server's
  clock; letting go (`wrap-stop`), an attack or a block abandons it, and a
  blow on the body or its own strike ends it. Meanwhile a slow walk, no
  run, dash or jump, and the body crouches (the wrapping pose). One roll on
  the worst wound a working hand not on the wound's own arm can reach;
  never the heart. A muscle wound takes 1, a limb's artery or stump 2, the
  neck's artery 3, each a step of its drain. A band shows cream on the
  part's skin, red while the wound still drains; an edge or point that
  removes flesh within two rows of it cuts it. Pain's hook (a wrap lowers
  pain) is a comment in `bandage::finish` for slice 3.
- **Clotting** is a figure in the body's profile (1000 ordinary; the
  clone's rolled in `bleed.clot_min_pm`..`max`, 700..1400; settable in the
  ` menu): a muscle wound's drain falls at `bleed.clot_ul_s2` (0.54 ml/s a
  second) × it. One dagger poke or slash closes within about a minute
  having let out under a quarter of the blood; six at once bleed a body
  out. Arteries, the heart, the neck and stumps never clot.
- **Blood returns** over `bleed.refill_ms` (240 s whole) once nothing
  drains; a faint still does not wake.
- **The clone wraps** (`mend.js`, over Gear): with a roll, a hand and a
  wound past `clone.wrap_ul_s` (20 ml/s), an artery, or woozy, it backs off
  to `clone.wrap_range_mm` (3 m) and wraps; a blow interrupts it and it
  fights `clone.wrap_retry_ms` (2 s) before trying again. The ` menu has
  "wrap now", each body's roll count and clotting.

- **(owner, after playing)** While O is held, a ring like the charge's
  fills round the centre dot in the bands' cream, showing how long the wrap
  has left (`Hud.wrapLook`). A blow on the wrapping player ends the ring with
  the wrap.

### Slice 3, pain and adrenaline (branch `blood`)

- **Pain** (`pain.rs`, `pains` table, format 49): per voxel removed or
  crushed (flesh 30, nerve 80, bone 120), a bruise 5, a bone newly broken
  400 a level, to 2000; halves every 8 s; open wounds ache under it. A wrap
  eases it by 150.
- **Flinch:** a blow of 150 pain, or one that bites or breaks bone: 0.4 s in
  which the body's strikes are refused (quiet) and the browser drops its
  windup and pushes it back as a parry, never opened.
- **Grit** (profile row; 1000 ordinary, the clone's rolled 700..1400,
  grows with pain taken past it, to 2500; ` menu): wear starts past
  300 × grit and is whole 600 past it, taking up to 35% of push and grip
  (exactly 1000 in no pain), trembling the player's view, shaking the
  clone's blow height and stretching recovery up to +50%.
- **Adrenaline:** a serious wound on a body that lived through the blow
  surges it 6 s (no stacking; a new one only after the 8 s crash): push,
  grip and step ×1.15, wear and woozy held off, the sound at full strain,
  and no faint from blood until it ends; then the crash takes its wind.
  Instant deaths and the undead get none. A heart thrust now drops the
  body when the surge ends (about 6 s).
- **The stand-ins** (`strainOf`, `Feet.hurt`) read pain and blood.
- **Not built:** a roaring voice and a rougher gait (the surge shows as a
  full heart and breath and a quicker step); the crash's slow wind return
  (the wind is emptied, the gasp does the rest); the duel simulator knows
  no pain.

### Slice 4, the organs (branch `blood`)

- **Four tissues** after Artery, carved only from gut cells (Gut's material
  and density; `voxels::organ_at`): the liver (upper belly, the body's
  right, 46 voxels), the spleen (upper left and back, 15), the stomach
  (the rest of the upper belly, 89), the intestines (below and the bowl,
  249). They draw as the gut for now (a colour of their own would move the
  pinned look in `bruise.test.mjs`). The label pins and `clone.bin` were
  re-recorded on the owner's word. Format 50.
- **Retching** (`organs.rs`): a stomach or intestine wound retches the body
  in waves (1.5 s, every 6 s from the stomach, 12 s from the intestines)
  while it drains: it doubles over (crouches), and the server refuses its
  strikes and guard (`retching`, quiet); adrenaline does not hold it off.
  Vomit is not drawn.
- **Suffocation:** both lungs below 30% of their spawn (left and right by
  the voxel's side), or the cord cut in the neck: faint at 8 s, dead at
  15 s (`Suffocated`), held off while a surge lasts.
- **Spilled intestines:** a cut through 6+ intestine voxels marks the wound
  spilled: a loop hangs from it, and it takes a roll more to close.
- **The liver and spleen** bleed 40 ml/s a voxel: a spear into the liver
  kills in 30 s, into the spleen in 24.5 s (`print_clocks`).
- The undead neither retch nor suffocate. The ` menu: retch now,
  suffocate now.
