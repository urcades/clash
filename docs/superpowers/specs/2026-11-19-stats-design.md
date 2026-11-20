# Stats and builds: design

2026-11-19. Backlog project 4. Status: approved by the owner 2026-11-19.

## Why

Every body in the arena is the same body, and the opponent is a clone of the
player. The force model (project 3) left sockets for a body's own strength and
mass but both fighters share one figure for each (`ARM_PUSH_NMM` 40 N·m,
`BODY_SHARE_G` 2 kg). Stats are, in the owner's words from the backlog, the
tool for making different characters and opponents.

The owner, 2026-11-19:

- "it shouldn't be an exact clone. We should randomize (within reason/bounds)
  the stats every time an enemy respawns."
- "for strength, it would be interesting to actually add more distinct muscle
  voxels, all while mostly respecting the existing character design we've
  established. it might be simply shading/texturing the voxels differently to
  indicate muscle tone".
- "Size is also a matter of figuring out a way to parametrically expand/size
  up/bulk the existing humanoid figure, so we can show a hulking human, vs. a
  frail one, vs. a 'normal' one."
- "I don't think endurance or speed need external/visible signals - it should
  be realistic/innate/implicit. It should come out in movement/recovery."
- "When a new opponent walks in, based on size/musculature alone for now ... I
  want to be able to immediately tell if they will have the ability to
  physically best me, and to update my attack/defense strategy accordingly".
- "let me pick a build at the start of the game, and every time i die. we
  should also let various aspects of the character be configurable with the `
  menu, as numbers."
- "certain actions contribute to the growth of each stat/numeric measure, which
  in turn should affect the makeup of the body. Like if you dash or run a lot,
  you should 'level up' speed/endurance. Holding/charging weapons could level
  up endurance. swinging weapons or cutting into an enemy could grow strength".
- Growth shows on the body "after each kill".
- "a few named bodies is fine. we should have a default, a more muscled one,
  maybe a herculean/demigod body, maybe a pudgy/fat body", and "a more
  emaciated/skinny body".

Earlier rulings (2026-11-17, backlog): every source at once (baseline, chosen
build, spawn variance, growth in play); "Mostly invisible… A TAB menu that
shows them is acceptable. No bars"; a strong enough fighter cleaves armour or a
body with a light attack.

## The one idea

**A body is a handful of figures, and the figures are both how it looks and how
it fights.** The look cannot lie: what reads as strong is strong, what reads as
heavy is heavy.

## Goals

- Each body carries its own figures. The opponent's are rolled within bounds at
  every respawn; the player's come from a chosen named body.
- Frame, muscle and fat reshape the existing sculpted figure: same skeleton and
  approved design, different thickness of limbs, chest and shoulders, and of
  the muscle and fat layers. Shading adds muscle definition, and shows ribs and
  joints on a gaunt body.
- At first sight of an opponent, size and musculature alone tell the player
  whether it can physically best them.
- Endurance and speed have no visible sign; they show in movement and
  recovery.
- The figures feed the force model and the feet. Weight is counted from the
  voxels the body really has.
- What a fighter does raises the matching figure during a life; the body
  re-forms to match after each kill. Death returns the player to a chosen
  body.
- The ` menu shows each body's figures as numbers that can be set.
- The opponent lives under every rule the player does, growth included.

## Non-goals

- Height. Joints stay where the poses, swings and reach expect them; only bulk
  varies. (Side list.)
- Strength measured from the muscle voxels actually present, so that cut
  muscle weakens the arm directly. The existing rules for wounded limbs go on
  applying. (Side list.)
- Stats that have nothing to change yet: grit (needs pain), constitution and
  clotting (need blood), perception (needs senses). Each arrives with its
  project.
- Reflexes and balance. Guard and parry exist, so these could be a later slice
  of this project; not in this pass.
- Allocated experience points and levelling up (side list, the owner's "think
  like elden ring").
- Creatures other than the human, armour, clothing.
- Bars or any on-screen meter.

## Anti-goals

- A build that is simply the best. Bulk and muscle are weight, and weight
  already slows the feet and the dash.
- A look that is a costume: a body that looks bigger but is no bigger a target
  and no heavier.
- Growth earned without resistance (swinging at air, standing in a corner).
- Growth that heals. Wounds carry through a re-form as they carry between
  kills today.
- Any change to the default body. It stays today's body voxel for voxel, so
  the fight between two default bodies and every recorded test are unchanged.

## Constraints

- The server decides every blow and owns each body's figures. The browser draws
  and predicts from the figures the server sends.
- Pinned fixtures are never re-recorded without the owner. With default bodies
  none may move.
- No save-format or schema bump without asking. Storing a body's figures in
  the arena most likely needs FORMAT 46 → 47: stop and ask when it does.
- The ` menu's tuning knobs are counted (154, pinned in six places). A body's
  figures are a new section of that menu, not tuning knobs; if they cannot be
  kept out of the count, stop and ask.
- Every opponent change is proven with the headless duel simulator.
- The owner's method: playable slices on 8095, judged by play.

## Approaches considered

1. **Figures drive the body (chosen by the owner).** A body is a few figures.
   They reshape the sculpt and feed the fight. Weight is counted from the real
   voxels. Cost: strength is a number that matches the look, not something
   measured from the flesh.
2. **The flesh is the stat.** Only the body is stored; strength is counted from
   the muscle voxels present. Truest, but it would punish wounds twice (the
   game already limits what a wounded limb can do) and would change how
   today's wounded bodies behave, moving recorded tests. A later step.
3. **Shading only.** The voxels never change. Rejected: the look would be a
   costume.

## Design

### The figures

Each is a number with the default body at the middle of its range.

| Figure | Seen as | Does |
|---|---|---|
| Frame | broad or slight build | weight; the body's share behind a thrust; resistance to being knocked back; heavier feet |
| Muscle | muscle thickness and definition | the arm's push (how fast a weapon moves, how hard it lands) and the legs' drive |
| Fat | softness over the muscle | weight and padding against blows; no strength |
| Endurance | nothing | the size of the wind and how fast it returns |
| Speed | nothing | step, run and dash pace before the burden of what is carried |

Weight is not a figure. It is the mass of the body's voxels by material, and
it enters the feet's burden beside what the hands carry.

### The body's shape

The sculpt (`game/src/sculpt.rs`) is smooth blobs and tapered limbs, each with
a radius, filled in layers of skin, fat, muscle and bone. The figures scale
those radii and layer thicknesses by region; joints do not move.

- Frame widens or narrows the skeleton's cladding as a whole: shoulders, chest,
  hips, limb girth, and the bones' thickness with it.
- Muscle thickens the muscle layer most where it shows: shoulders, upper arms,
  chest, thighs, calves.
- Fat thickens the fat layer most at the belly, hips and thighs.
- Shading: more muscle and less fat draws firmer definition lines; very little
  of both draws ribs, collarbones and joints.

At the default figures the result is exactly today's body.

### The named bodies

| Body | Frame | Muscle | Fat | Reads as |
|---|---|---|---|---|
| Default | normal | normal | normal | today's body |
| Slight | small | low | low | a small, light person |
| Emaciated | normal | very low | almost none | gaunt; ribs and joints show |
| Muscled | normal | high | low | athletic and defined |
| Herculean | large | very high | low | the demigod |
| Pudgy | large | normal | high | heavy and soft |

Endurance and speed for each are the builder's to propose so that every body
has a cost and a use (for instance the herculean body tires sooner than the
muscled one; the emaciated body is quick and easily knocked back).

### The demigod's measure

The owner, 2026-11-19: "the demigod should be able to cleanly cut a humanoid
in half vertically with the larger bladed weapons, and wield them as though
they are much lighter weapons (i.e., one-handing the executioner sword or
zweihander)".

This is the test the muscle range is set by, not a special case:

- **How it follows.** In the force model a weapon's turning speed is the arm's
  push divided by the weapon's resistance to turning. Muscle scales the push,
  so a body with several times the default push moves a Zweihänder in one hand
  as the default body moves a broadsword in one. A clicked swing's timing and
  force scale by the same push, for every weapon, with no per-weapon work.
- **One-handing.** Whether a weapon may be held and swung in one hand follows
  from the body's push against that weapon's resistance to turning, not from a
  fixed rule per weapon. For the default body nothing changes.
- **The cleave.** With the herculean body, a charged overhead cut with the
  Zweihänder or the executioner's sword on a standing default body parts it in
  two from crown to crotch. Slice 1 proves this with a test. If a rule other
  than force stands in the way (how far one blow may cut, the blade's length,
  bone), the builder reports it and does not bend the figures to hide it.
- The default body's own blows are unchanged.

### The opponent

At each respawn the opponent rolls every figure within bounds, anywhere in the
range and not only at the named bodies. The bounds are wide enough that the
extremes are plain at a glance. Its mind plans with its own body's real costs
and paces, as it already does with what it carries.

### Choosing a body

At the start of the game and after every death the player is shown the named
bodies and picks one before the bout begins. The exact form of that moment
(where the bodies stand, how one is picked) is left to the builder, to be
judged by play.

### The ` menu

A new section lists the player's and the current opponent's figures as numbers
that can be set. Setting a shape figure re-forms that body.

### Growth through use

- Each figure has a tally that rises with matching effort **against
  resistance**: muscle from blows that land or are blocked and from weapons
  met; endurance from wind spent and from time held at full charge; speed from
  distance run and dashes made while an opponent is alive. Frame does not grow.
  Fat does not grow by use (it may shrink a little as endurance grows; the
  builder's call).
- The figure itself rises at once and takes effect at once.
- The body re-forms to the new figures in the pause after a kill, while the
  next opponent walks in. Wounds, lost limbs and held items carry through.
- Growth lasts one life. Death offers the named bodies again.
- Growth is bounded: a life can move a body some way toward a neighbouring
  build, not from emaciated to herculean.
- The opponent grows by the same rules.

### What plugs in later

- Strength counted from the flesh (approach 2); height; reflexes and balance;
  grit, constitution, clotting, perception with their projects.
- Allocated points: a second way to raise the same figures.
- Creatures: another sculpt with its own baseline figures.

## Build, in playable slices

1. **Builds and the rolled opponent.** Figures on each body; the sculpt shaped
   by frame, muscle and fat with shading; weight from the voxels; muscle,
   frame, endurance and speed wired into the force model, wind and feet; the
   opponent rolled at each respawn. The player stays default. Felt in play: a
   different opponent after every kill, readable at a glance.
2. **Choosing a body, and the ` menu.** The six named bodies at the start and
   at each death; the figures as numbers in the ` menu.
3. **Growth through use,** with the re-form after each kill.

4. **Regrowth with scars** (added 2026-11-20). Owner: "it would be cool if we
   figured out how to regrow the body (after healing, stat increase, etc.) and
   incorporate scarring so it's clear where damage ocurred"; trigger, owner:
   "after each kill seems good".
   - In the pause after a kill, where the body re-forms, flesh that was cut
     away grows back. A severed hand, arm, leg or head part stays lost.
   - Regrown flesh is scar: drawn paler and pinker than skin, without the
     muscle shading, so every old wound shows. Scars last the life and add up.
   - Scar is only a look: it cuts and bleeds as ordinary flesh.
   - The opponent follows the same rules.
   - Approaches: heal after each kill (picked); heal over time (set aside: it
     makes backing off a tactic and meets bleeding); a debug key only (set
     aside).

The owner plays each slice on 8095 before the next begins.

## Left to the builder

- The figures' units and ranges, and the exact scaling of each radius and
  layer.
- How the figures are stored, sent to the browser and kept in step with its
  prediction.
- How the body's solids used for hits, guards and reach follow the new girth.
- How a re-form maps existing wounds onto the new shape.
- The rolled bounds, the named bodies' exact figures, and each growth rate and
  cap.
- What the opponent's mind needs so that it fights sensibly in any body.

## Calls made here, for the owner to check

- Five figures in this pass; the rest wait for the systems they change.
- Six named bodies: default, slight, emaciated, muscled, herculean, pudgy.
- Size is bulk, not height.
- Growth needs resistance; frame never grows; growth lasts one life and is
  bounded.
- Wounds carry through a re-form.
- The muscle range is set so the herculean body meets the demigod's measure;
  one-handing follows from strength, not from a per-weapon rule.
- The opponent grows by the same rules.
- No independent review of this document before building, in keeping with the
  playable-slice method.
