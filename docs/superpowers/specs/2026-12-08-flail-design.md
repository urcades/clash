# The flail: a weight on a chain

**Status:** approved by the owner 2026-12-08 ("Approve"), with all six
answers in section 1 as recommended ("All of these sounds good, and
expected for the weapon"). Slice 1 waits for the weapon lab (PR #2) to
merge.

Project 2 (weapon variety), the entry the backlog calls "the one that is
not cheap": "a simulated weight on a chain, spun up for momentum". Set
aside from batch 2 by the owner (2026-12-07: "its own project after this
batch"). Builds on the force model (`2026-11-18-force-model-design.md`,
the live weapon in `game/src/live.rs` and `game/client/live.js`) and the
weapon lab (`2026-12-07-weapon-lab-design.md`, PR #2, not merged).

Lines marked **(owner)** are the owner's words or direct answers. Lines
marked **(call)** are the designer's choices, for the owner to check.
Everything else is left to the builder.

## 1. The owner's questions

| # | Question | Answer | Owner (2026-12-08) |
|---|---|---|---|
| 1 | Which variants | a one-handed flail, two heads: an iron ball (the flail) and a spiked ball (the chained morning star); the two-handed war flail a later slice | yes |
| 2 | How it is swung | a click is a quick unspun swing; holding spins the head up; release throws the spin into the aimed blow; no stab | yes |
| 3 | The chain meets a guard | the chain stops, the head goes round and lands behind; tangling and yanking a weapon away a later slice | yes |
| 4 | It can hit its wielder | yes, by the same physics as any blow | yes |
| 5 | Parries and clashes | a blade cannot parry the head; meeting the chain it is wrapped; a shield blocks square-on; no clash on the chain | yes |
| 6 | How it is built | a weapon lab file, after PR #2 merges, with one new idea in the format: two rigid parts joined by a chain | yes |

## 2. Goals, non-goals, anti-goals

Goals
- A head whose speed is real: it lags, whips, spins up and carries on,
  and the blow it lands is its own mass at its own speed.
- A chain that is a chain: it goes slack, it wraps what it meets, and the
  head on its end goes on round.
- Everything the head and haft strike, they strike by the rules every
  weapon strikes by (matter, wounds, armour, wear, the readout).

Non-goals (for now)
- The clone choosing or fighting with the flail (it ignores new weapons
  until it is taught them, as with batch 2). It must still be struck by
  it, and its guard and shield meet it, by the shared code.
- The two-handed war flail, the three-chain flail, tangling and
  disarming: later slices (section 10).
- A chain in the hazards (climbing chains, the chandelier's chain):
  separate, though they may share the chain's code later.

Anti-goals
- No pin moves: every existing weapon gives exactly the rows and wounds it
  gives today. The flail adds; it changes nothing.
- No save-format bump beyond what new rack places need (and none at all if
  it lives only in the lab's files and the backtick menu until the owner
  wants it on the racks).
- No "flail stat": its force comes from the head's simulated speed and its
  voxels' mass, not a stored row.

## 3. What exists today, and what the flail breaks

- **Every weapon is one rigid line.** A strike line is a path of samples,
  each a `base` and a `tip` (`strike::Sample`); the clash, the guard, the
  shield and the body test all sweep that one segment, inflated by the
  zones' half thickness. A flail is a haft, a bending chain and a head,
  and the head is not on the haft's line.
- **The live weapon** (`live.js`, `live.rs`) already has a held weapon with
  its own motion trailing the arm, pushed no harder than the arm's
  strength, with gravity on its balance. The server judges each claimed
  blow's speed against the fastest that arm could turn that weapon
  (`ω_max`). The flail's head is the same idea one joint further out.
- **The ragdoll** (`game/client/ragdoll.js`) already runs particles under
  distance constraints; the chain can use the same kind of solver.
- **Pendulums** (`mech.rs`: the chandelier, the cage) are swung things on
  ropes, but rigid, keyed and server-side: not a fit for a chain in a hand.
- **The morning star** today is a spiked mace on a haft (`arms.rs`,
  `"morning-star"`, keeps its own rows). The chained one needs another
  name (section 4).

## 4. The weapons (all numbers starting points)

| Weapon | Hands | Shape | About |
|---|---|---|---|
| Flail | 1 | a 0.45 m wooden haft, an iron ring, 0.40 m of iron chain in 6 links, a 90 mm iron ball | 1.6 kg, the head 0.9 kg |
| Chain morning star | 1 | the same haft and chain, a 90 mm iron ball with spikes (`spikes 3`, as the morning star's head) | 1.7 kg, the head 1.0 kg |

- **(call)** Named `flail` and `chain-morning-star`, so the existing
  `morning-star` keeps its name and rows.
- **(call)** The haft is a weapon in its own right: a short club that
  strikes blunt, and the hand's grip.
- Later (section 10): the **war flail**, two hands, a 1.4 m pole and a
  0.5 m iron-bound wooden striker on a short chain or a hinge of two
  links; the same physics with a shorter, stiffer chain.

## 5. The chain

- **(call)** The chain is a few point masses (one per link, 6 by default)
  joined by fixed-length constraints, its first point fixed to the haft's
  tip and its last joined to the head's centre, stepped with the head by
  a position-based (Verlet) solver several times a frame, with gravity,
  a little air drag and no stretch. It bends freely and does not push
  (slack chain carries nothing; taut chain pulls).
- **(call)** The head is a rigid ball of its voxels' mass. The haft is
  driven by the arm exactly as a live weapon is: pushed toward where the
  pose puts it, no harder than the arm's strength. The chain's pull on
  the haft's tip pushes back on the arm (a spun head drags the hand round
  and slows a turn), so a heavy head on a weak arm is hard to stop.
- **(call)** Where it runs: in the browser, every frame, for every flail
  in the scene (the player's, and either body's in either hand), by one
  module shared by the player and the clone (the standing 1:1 rule). The
  server does not step the chain; it judges what the browser claims
  (section 7), as it does the live weapon.
- The chain meets solid things: the floor and the place's matter, a body,
  a held weapon's solid, a shield. Each link is a small sphere (the
  chain's half thickness); a link that meets something stops there and
  the rest of the chain goes on round it (the wrap, section 6). The head
  is a sphere of its own radius.

## 6. Swinging it

- **(call)** **A click** is the usual swing (slash, sweep, backhand,
  chop, by the aim as today) carried out by the haft; the head lags
  behind the haft and comes round late and fast. Its blow is wherever the
  head is when it meets something, not where the keyed swing says.
- **(call)** **Holding** the button spins the head: the haft makes small
  circles (beside the body for a slash or sweep, overhead for a chop) and
  the head goes round on the chain, gaining speed toward the most the arm
  can give it. This replaces the charge for the flail (the charge's
  "longer, fuller wind-up", now literally so). The spin has no cap but the
  arm's push against the head's drag, and it costs stamina as a held
  charge does.
- **(call)** **Release** sends the haft through the aimed swing from
  wherever the spin is, and the head leaves the circle along its tangent
  toward the aim. A release at the wrong point of the circle throws wide;
  the timing is the skill.
- **(call)** **No stab.** The thrust key jabs the haft's end (blunt, the
  haft's own mass), as the fists punch.
- **(call)** **The wielder can be struck** (question 4): a head that
  bounces off plate or stone, or a swing stopped short, comes back on the
  chain, and if it meets its own wielder the blow is judged like any
  other. The page stops a resting head from striking its own wielder at
  carrying speed (below the live weapon's brush speed, 600 mm/s, no
  blow).
- Carried: the head hangs below the haft on its chain and swings with the
  walk; dashing and turning swing it; a hanging head brushing the other
  body at speed is a live blow, as any live weapon's.

## 7. What a blow is

- **(call)** A flail strike line carries, per sample, the haft's base and
  tip as today and the head's centre and the chain's points (6) after
  them. A new line kind (`fstrike`, and `flive` for the carried flail) so
  the existing strike line's shape and its pins do not move.
- **(call)** The server rebuilds the haft segment, the chain (a polyline
  of small spheres) and the head (a sphere) from the samples, and tests
  each against what they meet as today's solids are tested (`clash`,
  `guard`, `strike::apply`), the head first.
- **(call)** The blow's momentum is the head's mass times its speed
  across what it meets, at the instant it meets it, plus nothing for the
  chain (a chain cannot push). The haft's own blow (a jab, a short club
  blow) is judged as the live weapon's.
- **(call)** **The check.** The head cannot go faster than the arm can
  make it: the server holds the claimed head speed to a bound from the
  arm's push, the head's and haft's mass, the chain's length and the
  spin's time (a spun head's speed rises toward `v_max = r ω_max`, `r` the
  haft and chain together, `ω_max` the live weapon's rule for that whole
  mass at that reach). A claim over the bound (with the usual slack) is
  refused, as the live weapon's is. It also checks that the chain's
  points stay the chain's length apart and that the head is at the
  chain's end.
- The head's zone (blunt, or blunt with `spikes`) decides the wound by
  the existing rules: the ball crushes, the spiked ball crushes and its
  spikes go in. Plate turns it less than a mace of the same speed, because
  the head's speed is higher than a mace's can be.

## 8. Guards, shields, parries and clashes

- **(call)** **The wrap.** When a link meets a held weapon's solid or a
  shield's rim, the link stops there and becomes the chain's new pivot;
  the head goes on round it on the chain's remaining length. If its path
  round takes it into the body behind, it strikes with the speed it has
  left (less what the stop cost). A guard or shield that stops the chain
  takes the chain's pull as its load (`guard::take`), not the head's blow.
- **(call)** **A shield square-on** (the head itself meets the face)
  blocks it as it blocks any blow, by the clash sum against the head's
  momentum.
- **(call)** **No parry of the head.** A fresh-raised guard that meets the
  head in the window does not stop it; met on the chain, it wraps. A
  shield's parry still works on the head (a shield is a plate, not a line).
- **(call)** **No clash** on the chain: blade on chain is a wrap, never
  the clash sum. The haft clashes as any weapon's handle does (not at
  all: today the handle is not part of the solid).
- The flail's own guard: raised, it is the haft only, a poor guard
  (section 9's readout says so).

## 9. Building it in the weapon lab

- **(call)** The flail is a lab file, built after PR #2 merges, and the
  format gains a second rigid part and a chain:

  ```
  clash-weapon 2
  name flail
  template flail
  material iron ...
  material wood ...
  zone haft blunt
  zone head blunt
  part haft                       # the voxels after this line belong to the haft
  voxel 0 0 0 wood 20 grip -
  ...
  part head                       # the head's voxels, about its own centre
  voxel 0 0 0 iron 20 face head
  ...
  chain haft 0 22 0 head 0 0 0 links 6 length 400 iron 30
  ```

  `chain <from part> <x y z> <to part> <x y z> links N length mm
  <material> <grams per link>`: where it is fixed on each part, its
  links, its length and its matter. A file without `part` lines is a
  version 1 weapon, read as today. The format document
  (`docs/weapon-format.md`) gets the new lines and their rules.
- **(call)** A new template, **`flail`** (one hand; its swings are
  section 6's), and later `war-flail` (two hands).
- The lab page draws the chain hanging, and its readout shows the head's
  mass, the chain's length, the reach at full stretch, and the fastest the
  head can be spun by each build.
- The test bench gains a spun blow: `test body chest spun` strikes with
  the head at the speed a full spin gives.
- **(call)** On the racks only once the owner has played it: until then it
  is in the backtick menu (as every lab weapon is), so no save-format bump.

## 10. Slices

1. **The chain, seen.** The chain module (`game/client/chain.js`): the
   flail in the hand, hanging and swinging as the body walks, dashes and
   turns; the lab file and its reader (version 2). No blows yet.
   (As built, 2026-12-08: `game/client/chain.js` steps a Verlet chain,
   six substeps a frame, gravity, air drag and the floor, the pinned end
   moved through the substeps so a swung haft whips it; every drawn body
   showing a weapon whose row has a `chain` hangs it, so the hand, the
   clone, the rack, the back and the floor all do (`chainFrame` in
   `main.js`). The weapon file's version 2 (`part`, `chain`) is read by
   `lab::parse`; the held part is the weapon row and the item model, the
   head and chain are sent in the `arms` frame's row as `chain` for the
   browser alone. Both flails are shipped lab weapons on the `hafted`
   template (an iron cap at the haft's tip is its "head" zone), so the
   haft swings as a light mace and the head does not strike yet. Taken
   from the backtick menu; not on the racks, so no save-format bump. The
   lab page refuses a version 2 file until slice 5.)
2. **Swinging and spinning.** Click swings with the lagging head; hold to
   spin, release to throw it; the jab.
   (As built, 2026-12-08: `game/client/flail.js`, one module for both
   bodies, its state per fighter in `main.js`'s `flailStates`. A click is
   the keyed swing as before, the head left to the chain. Held, a slash,
   sweep, backhand or chop spins: the wrist turns the haft in a small cone
   (`flail.spin_mm`, drawn on the item's matrix, `flailRoll`), at least as
   fast as the chain swings of itself, then a lead ahead of the head; the
   rest of the arm urges the head round with `flail.spin_push` of its
   force at the hand, less as it nears the fastest the arm can whirl the
   whole flail (Live.whirl's rule at the head's reach), about 11 m/s
   after a second for the default body. The hold is still the swing's
   charge: its stamina cost and its haft blow are unchanged; the ring
   shows the spin's speed over that most. Let go, the wrist eases out over
   120 ms and the head goes on along its tangent. The stab and lunge are
   the haft's jab (the keyed stab, its iron cap blunt), no spin. The
   chain's pull gives the arm toward the head (`flail.pull`, at most 0.35
   rad, while carried or spinning). Slice 3 reads `flailStates.get(id)`:
   `mode` (idle, swing, spin, release, jab) and `head` ({ at, v, speed }).)
3. **Blows.** The new strike lines, the server's rebuild and check, the
   head's wounds on bodies, armour and matter; striking its own wielder.
   (As built, 2026-12-08: `game/src/flail.rs` judges, `strike::apply_flail`
   lands. Every frame, after the chains are stepped, `flailBlows` in
   `main.js` takes each fighter's flail's head (its centre, a ball of the
   head's radius, the server's `radius_mm` in the arms row) against the
   other fighter and its own wielder, relative to the body met, once a
   pass and over 600 mm/s (`Live.may`). Met, it sends `fstrike` (swung,
   spun, let go) or `flive` (carried, or a jab's head): the strike line
   with the chain's point count after the sample count and, after each
   sample's haft, the head's centre and the chain's 7 points, fixing to
   eye (`Flail.line`). Both are judged alike: each link no longer than
   its length × 1.25 + `flail.slack_mm` (40 mm, the one new knob), the
   fixing that near the haft, the head its eye's 40 mm from the chain's
   end; the head's speed no more than the whole flail whirled at its
   reach by the live weapon's rule (about 17 m/s for the default body)
   plus the bodies' share, × 1.25 (the spin's time is not counted: the
   bound is what a spin tends to); then the blow is the head's mass ×
   its speed on the last step, the speed factor on top, as a live blow
   (no roll, no cadence, one per body each 250 ms). What meets is the
   head as a row: a 10 mm segment through its centre swollen by its
   radius, the stored mace's head's zone, or the morning star's for the
   spiked head (its spikes go in), its weight the head's. Bodies, armour
   and a held weapon in its path go by the live blow's rules (a guard,
   a shield or a clash meets the head as a blunt head; slice 4 changes
   that); a head come back at its wielder meets no weapon. The head's
   ball come into a wall, the floor or a block at 600 mm/s or more sends
   a `stone` line as a live weapon's, at the haft's tip (the head is no
   part of the item, so the server weighs that meeting by the haft's
   cap, not the head: a gap). The haft's own blow is still the keyed
   swing's light mace and the carried haft's live line, unchanged. Reply
   `flailed`; refusals `fstrike:` / `flive:` go to the console.)
4. **Guards and shields.** The wrap, the shield square-on, no parry, no
   clash on the chain.
   (As built, 2026-12-08: the server (`strike::apply_as`, `chain_met`)
   sweeps each claimed link, a capsule of `flail.link_mm` (8 mm), against
   the other body's held and stowed weapons and shields, as the head is
   swept. A link that meets one before the head does is a wrap: the head
   meets no weapon and lands on the body behind; its blow is held to the
   speed the claim shows at the end, at most the fastest it went up to the
   meeting less `flail.wrap_cost_pm` (150) of it
   (`flail::wrapped_units`); a guard there takes `flail.wrap_load_pm`
   (500) of the head's momentum as its load (`guard::take`, capped by what
   the guard brings), and may be knocked open by it. The `met` reply says
   through, at the stop's cost; it is never the clash sum and never a
   parry, and nobody is stopped. The head met first, by a blade or a
   shield's face, is judged as before (the clash sum, the guard's load),
   but a blade never parries the head; a shield still does. The flail's
   own guard was already the haft only: the guard's solid is the held
   row, which is the haft and its cap, and its weight is the haft's, so it
   is a poor guard; nothing changed there. In the browser (`chain.js`)
   `step` takes obstacles (`Chain.obstaclesOf`: the other fighter's
   `foeSolids`, each weapon zone a capsule, a shield's plate a slab and its
   rim's edges capsules, swollen by `flail.link_mm`): every chain point is
   kept out of them, and a link whose middle meets a capsule (swept
   through the substep) gets a pivot there; it bends over it as a pulley,
   so the rest of the chain and the head swing on round it, and it slides
   along what it wraps. It lets go when the link straightens clear of the
   capsule or slips off its end, goes slack (under 70% of its length), or
   the obstacle is gone. Only a fighter's held flail wraps (`chainObstacles`
   in `main.js`); a carried flail's head is still not kept out of solids
   itself. A full turn round a thin post stays wound until the chain
   slackens. The head into a wall, the floor or a block now sends its
   `stone` line with the attack `flail`; the server (`stone::meet`) then
   lets the block take the head's own mass at that speed, a blunt face,
   and marks nothing of the item. Three new knobs (472). Tests: the wrap
   loads the guard and the head lands, lighter; a carried sword is wrapped
   with no load; a fresh blade guard does not parry the head; a shield's
   face parries and blocks it; a node test of a chain whirled into a post.)
5. **The lab.** The `flail` template, the chain drawn and read out, the
   spun test on the bench.
   (As built, 2026-12-08: `lab::TEMPLATES` gains `flail`, one hand,
   borrowing the mace's handling exactly as `hafted` did, so both shipped
   flails move to it with no row changed; it takes a haft's shape (a blunt
   first zone, then the cap) and a head on a chain, and a head on a chain
   takes no other template. The lab page opens version 2 files: the haft
   is edited as any weapon, the head and chain are kept and written back
   (a node test: read, write, read equal), and the head is drawn hanging
   from the cap, over its side and straight down at full stretch. The
   readout adds the head's weight, the chain's length and weight, the reach
   at full stretch (the hand to the head's far side) and the fastest spun
   head for each named build, the judge's `Spec::most` at that build's
   might (the default body about 17 m/s). `test body chest spun` (any
   target and place) sweeps the head through at that speed for the
   player's body by `strike::apply_flail`; on stone or timber, `stone::meet`
   with the attack `flail`. A design under test lends its head and chain
   to `lab::flail_of` on the test's thread. No new knobs.)

**(owner, 2026-12-08, project-wide)** Minimal tests: only for the
critical parts (the server's speed check and the new strike lines'
parsing); the feel is judged by playing. Each slice is merged and
deployed as soon as it works, for the owner to playtest.

Later, each its own small step once these are played: the war flail;
tangling a weapon and yanking it away; the clone using a flail; the
three-chain flail; flails on the racks.

## 11. Judge by eye

- Carried, the head hangs and swings with every step and turn, and never
  looks rigid.
- A click's blow comes late and hard; a spun blow is clearly heavier and
  clearly harder to aim.
- Against a held sword or a shield's rim, the chain wraps and the head
  goes round and strikes behind.
- A head that bounces off plate can come back at its wielder.
