# Backlog 2: after the primary pass

Written 2026-12-08. All 13 projects in `docs/BACKLOG.md` are built and merged.
This file gathers what they left behind: every "Left" note, the side list, the
open questions and the specs' "As built" notes, in one place. It is sorted by
kind of work and size, from the smallest and surest to the largest and most open.
`docs/BACKLOG.md` stays the record of the 13 projects and how they were built;
this file is only what is still to do. Nothing here is scheduled.

Source tags say where each item came from: `(project N)` is that project's
section in `BACKLOG.md`; `(side list: ...)` is the side list's group there;
`(X spec)` is a design in `docs/superpowers/specs/`; `(owner, date)` is the
owner's own idea. "(guess)" marks a guess. "(check: ...)" marks an item that
later work may already have done.

Cross-checked against the weather project and its fix-ups (generations 37 and
38) on 2026-12-09: no item is wholly cleared; six are partly done and say so.

| Tier | Items | In short |
|---|---|---|
| 1. Judge in play first | 9 | The flail and the sound pass, unplayed; a few older calls with no verdict on record. |
| 2. Fix-ups | 37 | Things that look or act wrong: tests failing on main, ragdolls passing through, lost marks, gaps in the server's checks. |
| 3. Tuning | 20 | Starting-point numbers never tuned, and constants that should be knobs. |
| 4. Small improvements | 70 | Finishing touches: a missing look, a missing case, the clone not doing what the player can. |
| 5. Quality of life | 13 | Controls, readouts, menus and keys. |
| 6. Larger additions | 36 | New mechanics inside the systems we have. |
| 7. New projects | 9 | Ideas big enough for their own design conversation. |
| 8. Open questions | 12 | Decisions only the owner can make. |

---

## 1. Judge in play first

Built and deployed, not yet played, or flagged for the owner's eye. Play these
before deciding anything below that touches them.

**The new-game screens** (generation 39; `docs/superpowers/specs/2026-12-09-new-game-screens-design.md`,
section 8)

- Cloth and mail have no gloves or boots: the page wears 14 pieces, the ranger's
  feet are bare. The knight holds the spear one-handed beside the kite shield.
- On the class screen the weapons stand upright in front of the figure, not in
  the grip; the pack and quiver are not drawn; the katana is hard to see on the
  fighter's plate.
- Not tried in the ring by a builder: the naked, page and fighter kits; a real
  death then R. One console warning on Start ("the weapon cannot move that
  fast"), likely the old weapon leaving the hand.

**The deathmatch** (generations 40 to 54; `docs/superpowers/specs/2026-12-09-deathmatch-design.md`,
section 9)

- Not played by the owner. Measured at 60 fps with six fighting and 50 corpses
  (day and night snow, 1024x768, one Mac); not checked full screen, on retina,
  or on another graphics card (guess: over 16 ms at twice 1920x1080).
- Not checked: a corpse in armour up close; the owner's own death and respawn
  on the final code; the duel's E key and wound wrap after the bot fixes.
- Falls and the moat are now judged by the server (rules as data, slice 2).
- No names drawn over bodies; the death screen names no killer.
- A ranger in the match has no quiver.
- A respawn reloads the page (a few seconds).
- Scores are in the durable store now (rules as data, slice 5): a restart
  carries the match on.
- The bots' helper costs about 40 % of a core and 500 MB; the image is 194 MB
  of the 200 allowed (trimmed 2026-12-10).
- Laying 50 corpses at once stalls the server and the bots' queued lines are
  then refused as too fast (paint, wraps); a fix was being built 2026-12-10.
- A bot once fell through the floor while limp; a bot swung a spear one-handed
  and was refused (the duel's clone shows the same warning); a leftover bow
  piece with no item lying as it (cause not found).
- Fire beside a frozen corpse neither woke nor burned it in 20 s (corpses may
  not burn at all; not checked).
- Each frozen corpse's group is still one draw per patch; falling snow and the
  ground are the largest costs left.
- The east and west racks and the great-weapon rack; the moat filling until it
  hides the spikes; wind strongest on the bridges; a place per page
  (`?place=hall`).
- Extras (bodies 3 to 6) don't get rain soak, dressing, the rack, growth or the
  readout; paint does not move to an extra's corpse; bags and quivers of bodies
  3 to 6 share drawing numbers with the duel's.

**Rules as data** (generations 62 to 69; `docs/superpowers/specs/2026-12-10-rules-as-data-design.md`,
section 13)

- Not played by the owner. Changes to judge: rain now soaks the bots (the page
  soaked only the player and the clone); a body dropped in from 4 m at spawn
  takes no fall damage; a deathmatch blow 1 m beside its target is refused
  (main took it); weather changes reach warmth at once, not eased over 3 s;
  effort is read from how a body moves, not what the player meant.
- On the moat's spikes, server and page can land a frame apart and so meet
  different spikes (9 against 15 in one check). Ice is taken as the water's
  level (a guess). A body sunk among spikes reads as in the air until it
  climbs out.
- Blows are checked by feet only (the motion store has no joint angles);
  tested with simulated lag, not real jitter; ragdoll and piece targets not
  checked. `dm.lag_ms` plus interp plus band past about 400 ms reads beyond
  the store's 500 ms.
- A restart drops the bots (new ones come in, tallies kept); a human page
  that never comes back is laid at its spawn point; a bot's running life isn't
  counted as its longest; not checked: a restart during the end-of-match
  board, or on the live site.
- The page's snow soak caps a frame at 0.25 s, so a slow or hidden page soaks
  less than the server counts (only seen with the pane hidden).
- Spawn heat: spawns sit a little closer to bodies walking between fights
  (9.1 % to 11.7 % within 8 m); hits are not counted, only swings and deaths.
- New knobs: `fall.air_mm`, `fall.push_ms`, `fall.check`, `dm.lag_ms`,
  `dm.band_ms`, `dm.blow_slack_mm`, `dm.heat_half_s`, `dm.heat_death`,
  `dm.heat_fight` (645 in all). Check modes: `?warmcheck` (`DM_WARMCHECK=1`
  for the bots), `fall.check`.

**The performance pass** (generations 57 to 61 and 63;
`docs/superpowers/specs/2026-12-10-performance-pass-design.md`, section 8)

- Stopped by the owner after slice 5. Slice 6 is kept on `claude/perf-6`
  (identical results, 43 % fewer voxels read, no faster); slice 7 was not
  built.
- The benchmark showed more frames over 20 and 33 ms after the pass than
  before. Slice 2's shader was ruled out (same pixels, same time); the memo's
  memory (garbage-collection pauses) was fixed as the likely cause, but frame
  times were not measured again with the pane shown.
- The 13 KB tuning frame goes out about 85 times a minute, the same each time
  (older than the pass); left because the page reapplies every value it
  carries.

**Spikes that kill** (generation 42; `docs/superpowers/specs/2026-12-09-spikes-design.md`,
section 6)

- A body's limp ragdoll drops between the spikes to the moat floor afterwards.
- The death report's first line names the foot for a spike that went on through
  the arm.
- Not checked in the page: a landing on a field spike.

**Solid bodies and pushes** (generations 45 to 49;
`docs/superpowers/specs/2026-12-09-bodies-and-pushes-design.md`, section 11)

- Not played by the owner.
- The clone's mind doesn't know it is being pushed; a pushed body is not slowed
  beyond the share it gives; bodies are parted on feet positions only.
- The clone's shove follows the shield's swing, not the line between bodies.
- A knocked-down body stops at the moat's lip: no shove into the moat was seen
  in three page tries.
- Not checked: the shield bash's look, the death report's words for flat and
  haft blows, ice and wet footing live, the field's pit and ditch on the page.

**Weather fix-ups** (generation 38; weather design section 15)

- The ring's pool is small: about 2 m², 8-15 mm deep, because the earth floor
  soaks and dries it (`rain.pool_l`, the earth's soak and dry rates). The flat 2 m
  band along the walls before the steps is the builder's reading of the drawing.
- The brazier melts a deep cone-shaped pit in the snow round its foot.
- The gate still throws a large soft curve on the wall behind it.
- The broadsword's swings never reach the floor (pinned paths); kicks pass through
  walls; a bare fist on stone doesn't hurt the hand.
- Fine snow is shading only, within 2.5-4.5 m: silhouettes stay smooth; no new
  mounds against things.
- Not seen on screen: caps on the gate top, racks and moving parts; a whole body
  in snow; held torches, burning bodies and oil fires as voxel flames; blunt dents
  on walls; breath by day; any sound by ear; 60 fps in a full blizzard.

**Weather and light** (generation 37; `docs/superpowers/specs/2026-12-08-weather-design.md`,
each slice's "As built" note)

- Cold may be too harsh: a bare body in snow and wind at night goes numb in about a
  minute (`cold.*` knobs). (slice 6)
- A big poured blood pool looks like a thick terraced mound; `liquid.blood_film`
  may need lowering. (slice 7)
- Fog banks read as gentle variation, not walls (`fog.bank_pm`). (slice 5)
- Breath puffs are small; snow shows faint straight lines across its surface;
  torch-halo shots showed faint streaks on a tower. (slices 6, 3, L3)
- None of the weather sounds were heard by ear; 60 fps never measured in a visible
  window (every builder's pane was hidden).
- Over budget, briefly: turning the wind's direction remeshes drifts at about 10 ms
  a worker step for 12 s; a very heavy bleed in rain about 3 ms a worker step.
- Rain fills hashed hollows only (rain everywhere cost 27 ms a step); the rest of
  the ground only looks wet. Lying snow is a shared amount, only touched columns
  stored. The field's stream, race, ditch, cistern and undercroft stay
  level-driven (making them voxel water would move pinned tests).
  (Snow on bodies and the view, listed here before, was built by fix-up 3.)
- Not built (from the notes): flying clods, missiles digging snow, banners in the wind, the clone lighting oil under you or luring you
  onto slick ground or keeping to the dark, wind for the gunner, strength wandering
  within a bout, best runs recording their weather, fire put out by water on the
  grid, moving mechanisms in the grid.

**The flail** (generation 34)

- A full spin into a bare chest does little on the bench (force 586, no flesh
  reached; a heavy two-handed mace swing is about 1047). The spun blow may need to
  hit harder; the owner chose to judge it in play. (status; project 2)
- The spin is helped by a push standing in for the whole arm (`flail.spin_push`):
  does it look right? (project 2)
- The design's checks by eye: the head hangs and swings and never looks rigid; a
  click lands late and hard; a spun blow is heavier and harder to aim; the chain
  wraps a sword or a shield's rim and strikes behind; a head bouncing off plate can
  come back at you. (flail spec, section 11)

**The sound pass** (generation 35)

- Every level is a first guess, to be tuned by ear, including the interface's own
  volume and the held sounds and priorities. (project 1; sound spec, section 10)
- The clone now hears every new world sound (bows drawing, reloads, the bell) at
  loudnesses set in `noise.js`. How it reacts is to be judged in play. (project 1;
  sound spec)
- Never heard in the game by a builder: the bell, the bout's start, the terminal
  and a spend, straps, the pack, the pry, a charge, the guard, a wrench, a jump, a
  crouch, a retch, a wheeze, waking, spikes, a pendulum, under water, the clone's
  handling. (sound spec, slice 6)

**Played, but no verdict on record**

- Behind a sword guard the clone now cuts at the guarding hand and forearm (the
  simulator's guard row went from 4 % to 100 % landed). (project 12)
- The clone's armour tactics: whether its thrusts find plate's gaps (each about
  60 mm), and whether WORN 8 is the right line for "battered". (side list: items as
  matter)
- The weapon lab's port made the thick-gripped two-handers lighter (Zweihänder
  2,328 g, was 2,864; executioner's sword 1,813 g, was 2,061). (project 13)

---

## 2. Fix-ups

Wrong behaviour, bugs, and things that look or act broken.

**Tests and tooling**

- Failing on main since the weapon lab's port: the server test
  `the_arms_frame_names_each_weapons_weight` and 7 client tests (figures, gloves,
  throw and weapons `.test.mjs`, including
  `a_strong_enough_body_unlocks_a_great_weapons_one_hand`) still expect the old
  parts lists and grams. An earlier check put some client failures down to cloud
  machines (pose pins, timing); worth sorting which is which. (side list: items as
  matter; side list: ranged part 3; status)
- A deploy that bumps the save format still wipes the floor and everything lying on
  it. (project 6, persistence)

**The flail**

- At close range the keyed swing's haft blow can land beside the head's. (project 2)
- The head's ball is not kept out of weapons and shields in the browser; a carried
  flail's head is not kept out of solids at all. (project 2; flail spec, slice 4)
- A full wrap round a thin post stays wound until the chain goes slack. (project 2)

**Bodies, ragdolls and blood**

- Ragdolls do not meet each other or items; they pass through. (side list:
  project 11)
- The limp living are not counted against `rag.awake_max`. (side list: project 11)
- Blocks fallen or moved by a mechanism are painted with blood at their plan place.
  (side list: project 11)
- Blood under the gallery or bridge also shows on the deck above it. (side list:
  arena slice 1)
- Wet and tacky blood is the page's only: a reload dries it all. (side list:
  project 11) (partly done by weather slice 7: spilt blood is now the server's
  grid water, so its pools and puddles survive a reload; the paint's wetness
  still dries)
- The automaton's oil stains draw as dried blood after a reload. (side list:
  creatures)
- A cleanly severed stump bleeds until death or R; a large wound that only partly
  refilled closes whole. (side list: stats)
- Corpses and cut pieces lose a body's shading (their figures are not sent).
  (side list: stats)
- The TAB Guard row has no weight row for a bandage roll (a console warning).
  (side list: project 11)

**Weapons and armour**

- Taking a one-handed weapon while a two-handed one is held leaves the two-handed
  one in the other hand. (side list: items as matter)
- The mace heads draw heavier than they weigh (3.7 and 5.5 kg of iron against about
  1.2). (side list: project 12)
- Bandages under plate are still drawn. (side list: items as matter)
- A menu-dressed clone mid-trip keeps dressing; a menu that strips it bare
  mid-fight reads as lost pieces. (side list: armour stand)
- Bullet holes are lost on a reload (the block's chip is kept). (side list: ranged
  part 3)
- A round meets a block at its muzzle speed, not the speed it arrived at, so a
  rifle round through stone at range is judged too hard. (side list: ranged part 3)
- A throw the server refuses: a mace and a morning star, one in each hand, seemed to
  fly and stay in the hand (2026-12-06). Not reproduced; the page now names the
  refusal's reason, so watch for it. (side list: throwing)

**The server's checks**

- The server does not know the walls: only the browser cuts a swing short, and a
  blade that starts inside a wall is not stopped. (project 3; side list) (check:
  the arena's slices may have given the server the place's blocks)
- A page can leave a fall unreported; the server only caps a reported one. (side
  list: arena slices 2 and 3)
- The server holds, rests and lands bodies by the place's original plan, not its
  changes. (side list: arena slices 4 and 5)
- Whether a weapon lodges in a block is the page's call. (side list: arena slices
  4 and 5)
- Endurance and speed growth are counted by the browser; the server only bounds
  them. (side list: stats)
- Putting on a lying quiver or pack is not checked for reach on the server. (project
  6, inventory)
- Ice load and fire heat are counted per open page (two pages count twice). (side
  list: hazards)

**The place**

- A body carried up the lift shaft's top is not caught. (side list: hazards)
- A crush death reads as a fall. (side list: arena slices 4 and 5)
- A fall after a shove is told in the log as a plain fall. (side list: project 11)
- The overhead view's camera ignores height. (side list: arena slice 1)
- A dotted line into the sky shows in some views. (side list: arena slice 1)
- The clone's map may not be told when blocks change (`Nav.touch` waited for arena
  slice 5). (side list: arena slices 2 and 3) (check: may be done by arena slice 5)
- A clone in heavy plate may still drown in the cistern: plate takes long to shed
  and a body faints 8 s out of wind. (side list: hazards; side list: project 11)
  (check: may be eased by PR #25's strap times and the pack shed first)

**The ladder**

- Bows and guns are still on the ring's racks; the design says they leave the ring.
  (project 9)
- Blood on your weapons is kept in the browser (`localStorage`), so another browser
  does not see it. (project 9)

---

## 3. Tuning

Numbers that are first guesses, and constants that should be knobs.

**Weapons and the force model**

- A stuck point: stick speed 3.5 m/s, pull 0.3 to 1.2 s and rebound 0.2 are
  unplayed. (project 3)
- Shields burden the feet at a quarter of their weight (a tenth restores the clone's
  old rate when circled). (project 3)
- The katana is only modestly fleet (run 8 %, dash 16 % over the broadsword); a
  sledgehammer clone cannot catch a circling player. (project 3)
- Idle weapons stop almost nothing; a brush knocks a weapon a few degrees. (project 3)
- Great weapons recover slowly (the sledgehammer about 2.2 s). (project 3)
- The arm's strength and the other force figures are plain constants; making any a
  knob needs the owner's word. (project 3)
- The great weapons' attack numbers are starting points. (project 2)
- Cloth softens a mace a lot (crush 76 against 125 bare). (side list: items as
  matter)
- The demigod's cleave clears by only about 3 % with the executioner's sword at a
  middling roll. (side list: stats)

**Bodies and growth**

- Growth rates and caps are the builder's first guess (the owner found growing an
  emaciated body fun). (side list: stats)
- Off-feet landings are harsh: a 3 m fall on the back crushes into the gut
  (`fall.blow_pm`). (side list: arena slices 2 and 3)
- Ribs and the skull break by thresholds set from fixed test swings only; not
  measured with armour, the stomp or the clone's blows. (side list: project 12)

**The place**

- Cutting the bridge down takes about ten sword heavies. (side list: arena slices 4
  and 5)

**Throwing and the bow**

- No feel yet for the wind-up time, speeds and spin, or the clone's 1.5 s wait and
  4 to 10 m band. (side list: throwing)
- The clone's throw retry (1 s) and give-up (5 s) are constants, not knobs. (side
  list: throwing)
- The clone's "you keep away" reason with the bow (8 m, 2.5 s) is constants, not
  knobs. (side list: bow)

**The clone and the ladder**

- Every opponent starts from the same `clone.bold_pm`, so temperaments do not
  differ by nature; grit does not offset pain beyond what `Feet.hurt` reads.
  (project 9)

**Steps, camera and first person**

- The new step numbers are constants in `motion.js`, not knobs; running across at
  full speed may look frantic. (side list: project 12)
- The first-person clear centre (`Camera.CLEAR`: 0.18, 0.45, 0.55 m, 0.75), and
  whether a wider clear area or a scale for body size is wanted. (side list: first
  person)
- The crosshair's red test is a capsule round the clone, a little generous at the
  edges. (side list: ranged aiming)

---

## 4. Small improvements

Finishing touches to systems that work.

**The clone's mind**

- It does not walk round to a plate gap (the side for an armpit, behind for a
  knee); it takes one only where its circling brings it. (side list: armour
  tactics)
- It aims a battered piece at its part's middle, not at the dent. (side list:
  armour tactics)
- Holes worn through a piece do not change its rack pick. (side list: armour
  tactics)
- It reads only your right hand (a left-hand weapon reads as fists); against fists
  it takes full light plate. (side list: armour stand)
- It never takes from your stand (the server lets it) and does not pick a knocked
  piece back up. (side list: armour stand)
- It uses neither the whetstone nor the anvil, and has no anvil of its own. (side
  list: items as matter)
- It picks the morning star over the mace beside a shield (reach). (side list:
  items as matter)
- It will not take a great weapon off the rack for one hand, only spawn holding one.
  (side list: stats)
- Its mind is not tuned for builds: a pudgy one with sword and shield barely attacks
  a circling player; an emaciated one chasing nearly never does. (side list: stats)
  (check: may be helped by the ladder's temperament)
- It does not choose the batch 2 weapons. (project 2) (check: may be done by the
  ladder's kit at the bell)
- It never puts on a pack or loots. (project 6, inventory)
- It never goes to the rack for throwing knives or javelins. (side list: ranged
  part 3)
- It stands still to draw a bow, and never answers your bow with its own. (side
  list: bow)
- It does not walk in on you with a spanned crossbow. (ranged part 3 spec)
- With a gun it often idles in the field's stream at spawn until it sees you, and
  fires from up to 35 m. (side list: ranged part 3)
- It does not use the aimed pose. (side list: ranged aiming)
- Throwing: it stands to wind up and throws only at a full wind-up; never throws a
  shield, nor at you when you are down, nor while pulling; does not insist on what
  it threw; throws its bow early only when you come in on it. (side list: throwing)
- It does not lie down to duck or play dead; `cower.js` on a down clone. (side
  list: project 11)
- It does not pry an automaton's plates. (side list: creatures)
- It knows nothing of breaking: it does not cut the bridge, nor keep out from under
  a piece. (side list: arena slices 4 and 5)
- With hazards: no roll when aflame; it does not throw oil pots or spring the
  trap. (side list: hazards) (partly done by weather slices L4 and 8: smoke now
  hides you from it by the one sight measure, and at night it fetches a sconce
  torch and lights it at a fire)
- It does not plan around pain or retching beyond its refusals, and does not know of
  broken ribs or skull. (side list: blood; side list: project 12)
- It walks back from its stand, so its first blow comes about 10 s later. (side
  list: armour stand) (check: the ring has no stand trips)

**Armour and the stands**

- A knocked piece drops at the feet; it does not fly. A pair's other side stays on.
  (side list: armour stand)
- Armour struck sheds no debris. (side list: items as matter)
- The blows that land push no body by armour's mass (only a parry's knock-back and a
  guard's push do). (side list: items as matter)
- The mannequins use the default body's post and shoulders: a bigger body's pieces
  hang wider. A growth re-form does not refill the stand. (side list: armour stand)
- The stand's empty times are kept in memory (a restart starts them again). (side
  list: armour stand)
- The orc wears a man's suit. (side list: creatures)

**Bow and throwing**

- A blow that crosses only the part of a lodged shaft sticking out does not snap
  it. (side list: bow)
- A skidding arrow drops rather than flying on deflected. (side list: bow)
- Arrows do not mark or hole a shield. An arrow or thrown thing in a shield is drawn
  only while the shield is held and cannot be taken out. (side list: bow; throwing)
- The bow on the back is not solid; the stave's limbs do not bend; the full draw
  stops about 4 cm short of the jaw; no move for the change-over. (side list: bow)
- Throwing has no wind-up pose and no streak; the thing stays drawn in the hand for
  a moment after the throw. (side list: throwing)
- Holding a wind-up does not spend wind. (side list: throwing)

**Weapons and the weapon lab**

- The lab page cannot edit the flail head's voxels. (project 2)
- A design saved in the lab is not put on a rack by itself (a small code change).
  (project 13)
- Obsidian has no swing rows of its own. (side list: items as matter)
- Slicers as a class (light, keen, poor against guards, good through material):
  expected to be data, not yet checked against the code. (project 2)
- Drawn against hit: a curved tip or an axe's beard is drawn a little off where it
  hits. (project 2) (check: may be done by weapon damage slice 2's worn item)

**Inventory**

- A pouch thing is drawn where a roll hangs, upright. (project 6, inventory)
- A blow does not meet what hangs on the body (only the stowed item is solid).
  (project 6, inventory)
- A quiver or a pack cut open does not spill. (project 6, inventory)
- A quiver held in the hand has no weight row. (project 6, inventory)
- You do not walk slowly while reaching into the pack. (project 6, inventory)
- A corpse's own places are not listed in TAB (it drops them at its feet). (project
  6, inventory)
- The quiver and the pack use the browser's own models, not weapon files. (project
  6, inventory)

**Bodies, blood and the insides**

- Arteries and the four new organs draw as muscle and gut. (side list: blood)
- The forearm and wrist hold almost no artery voxels; the trunk artery has a gap
  through the gut. (side list: blood)
- A blade passing a belt roll without touching the body never hits it. (side list:
  blood)
- Not built: vomit drawn; a roar or rougher gait in a surge; wind slowly returning
  after the crash. (side list: blood)
- The blood clocks hold the default body's measures only; named bodies untested.
  (side list: blood)
- Fat does not shrink as endurance grows. Scar is one flat colour and only a look.
  (side list: stats)
- A walking body brushing a wall does not smear it. (side list: project 11)
- Voxels a broken rib or skull drives in are not in a strike reply's totals. (side
  list: project 12)
- The automaton: a jammed limb is not locked at its angle on the page; the player's
  oil leak does not reach the floor; it cannot leave the cistern. (side list:
  creatures)
- The browser's own body capsules (feet's radius, guard-cover heights) do not follow
  a body's girth; the server's hits do. (side list: stats)

**Steps and movement**

- The pelvis does not turn to the travel. (side list: project 12)
- The jump reaches 1.2 m for every body; nothing in the field is climbable between
  1.2 and 2 m. (side list: arena slice 1)

**The place and hazards**

- Spikes strike only falls, not a walk or a push into them. (side list: hazards)
- Items and pieces do not float, and do not look wet. (side list: hazards)
  (partly done by weather slices 2 and 7: oil on water floats and burns; open
  ground looks wet in rain)
- Fire: braziers and candles burn contained; burnt timber is gone, not charcoal; no
  embers; a pot on its shelf does not break. (side list: hazards)
- Mechanisms: turning parts stay solid where built; the wheel's paddles carry no
  one; doors cannot be barred; the chandelier does not scatter its candles. (side
  list: hazards)
- The place does not mark thrown things; edge bites in blocks only in clicked
  swings. (side list: arena slices 4 and 5) (partly done by fix-up 8: every
  swing's blow on a wall or floor is now heard and leaves a scratch, dent or
  scrape; these are the page's scuffs, not bites taken out of the block)

**The ladder**

- A spared opponent waiting in its half stands frozen (it does not sit or wrap its
  wounds); walking out it may stop to pick a weapon up. (project 9)
- Blood on the opponent's weapons is not kept. (project 9)
- The after-fight report is unchanged (the run's lines are on the death screen).
  (project 9)

**Readout and logs**

- Heard lines have no direction but "behind you". (side list: project 11)
- The water's tint and washing are not told; no "the armour held" lines; no
  corpse's report page; some seen-log lines for rare creature events. (side list:
  project 11; creatures)

**Sound**

- Left silent by choice: a pack sinking, bleeding after the run, blood in the
  eyes, a crosshair hit tick (it would be a hit indicator). Also a ragdoll floating
  about, and a landing on ice heard as an ordinary landing. (sound audit; sound
  spec, slice 5)

---

## 5. Quality of life

Controls, readouts, menus and convenience.

**Weapons and firearms**

- "Automatic reload when the end of a magazine is reached". (owner, 2026-12-08)
- With two mannequins in reach, E aims at the nearer, not the one looked at.
  (side list: armour stand)

**Readouts and menus**

- No carried-weight line in TAB. (project 6, inventory)
- The weight readout is the weight at spawn: it does not change as a body loses
  parts or at the terminal. (side list: stats; project 9)
- The terminal shows figures, not what a point will make them. (project 9)
- The chooser shows the suits as a row of names. (side list: items as matter)
- The default, slight, emaciated and muscled bodies look alike front-on in the
  chooser. (side list: stats)
- The automaton's pry has no progress on the HUD and no reach check. (side list:
  creatures)
- A debug readout of the player's figures sits at the lower centre edge: remove it
  when the game leaves the test arena. (side list: stats)
- The backtick menu's change of frame, muscle or fat is a full rebuild that wipes
  wounds and starts the life's growth over. (side list: stats)
- `R` clears the spared opponents' waiting rows. (project 9) (guess: may be wanted
  as is)

**Keys**

- Nobody has allocated keys across what is left (a wrap key, suit cycling, test
  aids). `CLAUDE.md` lists I, M, O, U, Y and digits as free; `BACKLOG.md` says O,
  E, Y, M and U are taken. Settle the list; test aids could move to the tuning
  panel. (open questions)

**Cleaning up**

- Stripped armour pieces left lying and refilled ones add up on the floor. (side
  list: armour stand)

---

## 6. Larger additions

New mechanics inside the systems we have.

**Weapons**

- The war flail; tangling a weapon and yanking it away; the three-chain flail; the
  clone using a flail; flails on the racks. (flail spec, section 10)
- The great weapons' own swings (they use the sword's two-handed swings, never made
  for a 1.6 m reach). (project 2)
- Crossbow bolts: the design's heavier square-pointed bolts. (side list: ranged
  part 3)
- A chest strap of five throwing knives (drawn with Y on an empty hand) and a
  javelin carrier on the back. (side list: ranged part 3)
- Bow, arrows, guns, shields, gloves, fist and torch as lab weapon files (they keep
  their old rows). (project 13)
- On-body magazines as matter: shot, exploding, cut or battered, dropped; picking
  one up puts it on the body; a plate carrier adds places. (owner, 2026-12-08)

**Armour**

- "Ideally the armor grows with the evolving body as stats increase": a worn suit
  re-fits to the grown body, keeping its wear. (owner, 2026-12-07)

**Bodies and blood**

- Healing over time, or by rest or bandages (set aside when healing after each kill
  was picked). Fire and cauterising, undesigned. (side list: stats; project 5)
- Nothing mends a bone. (side list: project 12)
- Ragdolls: broken bones as loose hinges; corpses that burn. (side list:
  project 11)
- Severed parts that stay alive: an undead hand that keeps gripping, a head that
  bites (owner: later). (side list: creatures)

**Stats**

- Height as part of a body's size (today bulk only). (side list: stats)
- Strength counted from the muscle voxels present, so cut muscle weakens the arm
  directly (set aside: it would punish wounds twice and move tests). (side list:
  stats)
- Reflexes and balance as figures (guard and parry exist to receive them). (side
  list: stats)

**Creatures**

- Charge-up times by strength and agility: "some combination of strength and
  agility ... should play into the 'charge up' times used to charge swings to
  max velocity, or pull back arrows to max draw" (owner, 2026-12-09). Today a
  swing's charge is a flat 900 ms (`chargeMs`, main.js) for every body; the
  bow's full draw already scales with muscle (`shot.draw_ms` × draw weight ÷
  muscle, bow.js). There is no dexterity or agility figure: the figures are
  frame, muscle, fat, endurance and speed; agility could be speed, or a new
  figure beside reflexes and balance above.
- The rarer kinds as women; a woman's softer jaw and brow; an orc's face (heavy
  brow, tusks). (creatures spec, section 17)
- Plate for a skeleton; a dead skeleton falling apart at every joint, or pulling
  itself back together. (creatures spec, section 17)
- An undead that rises again, or rotted at spawn; undead or skeletons that fear
  fire. (creatures spec, section 17)
- Rust in water; an automaton repaired or wound up; an oil slick that floats and
  burns. (creatures spec, section 17)
- Armour refitted to a new wearer (a smith). (creatures spec, section 17)

**The arena and hazards**

- Climbing and more involved traversal: "definitely want to support climbing or
  more involved traversal at some point"; climbing ropes and chains. (owner,
  2026-12-06; side list: arena)
- Structural stress ("later for sure"): knocked-out blocks as rubble, pieces that
  topple. (owner, 2026-12-06; side list: arena)
- Moving surfaces. (project 10; side list: arena)
- A deliberate shove off a ledge. (side list: arena)
- Loose pieces of the place as improvised weapons. (side list: arena)
- Falling onto another body. (side list: arena slices 2 and 3)
- No knock-down on ice (the game has no temporary knock-down). (side list: hazards)
- Death in icy water, and water freezing in the cold. (side list: hazards)
  (partly done by weather slice 6: chill, shivering, numb hands and a tiring
  cold body are built, one rule for both bodies)
- Thrown water (buckets); fire spread by wind. (side list: hazards)
- General heat: a forge, metal glowing, tempering. (side list: hazards)
- The clone planning around hazards: luring, setting fires ahead. (side list:
  hazards) (weather slice 8 gave it care on slick ground and firmer routes, not
  this)
- One water level per basin; the current goes by flow box. (side list: hazards)
  (guess: only matters if water grows)

**The ladder**

- A cart in each half to drag corpses out, if they get in the way. (ladder spec,
  open question 2)

**First person and camera**

- The hand rig has one finger joint and no thumb joint: no trigger finger or
  wrapped thumb without a rig change. (side list: hands on ranged weapons)

**Tests and tooling**

- The duel simulator is behind the game. It models no blood, pain or organs; no
  armour weight; no plate gaps; no place that breaks; no guns, longbow or crossbow;
  no batch 2 rows; no push for the skeleton; the woman is a man; crawling blows from
  a standing root; the player does not swing from the ground; arrow wounds and
  throws are stand-ins; arena runs are melee only; its clone has the default body.
  (side list: several groups)
- Frame rate: 60 fps unmeasured in a visible window with the hazards and project
  11; the paint atlas's GPU cost; drawing hundreds of resting pieces. (side list:
  hazards; project 11; project 6, persistence)
- The inventory spec's `Place::On` rename was not done (a `Hung` place sits beside
  `Stowed`). (project 6, inventory)

---

## 7. New projects

Each needs its own design conversation first.

- **Arena selection.** "We should allow for the ability to select an arena": the
  original minimal square duelling chamber, the ruin refined, and a firearms-only
  arena (the long ring: cover, thin walls, glass) where both bodies wear modern gear
  (camo fatigues, knee pads, steel-toe boots, a plate carrier, MOLLE webbing, a
  modern helmet). The chooser gains a place choice. (owner, 2026-12-08; ladder
  spec, section 11)
- **The practice arena.** No enemy, hazards kept, "to dial in all kinds of
  movement" (walking, running, jumping, falls, climbing, scaling, crawling,
  rolling); maybe NPCs with a little talk, or one that triggers outfit changes.
  (owner, 2026-12-08)
- **Weather, and day and night.** Done 2026-12-09 (generation 37); see section 1.
- **Prosthetics.** At "altars", spend points not on figures but on replacing
  a limb lost or wrecked beyond what a wrap or the healing after a bout can
  mend: prosthetic arms and legs of different materials and capabilities,
  "an expensive fully steel arm that can actually grasp weapons, or a
  coarser/cheaper hook/blade hand"; the same for legs. A rough idea, to be
  refined. There are no altars in the game yet: the ladder's terminal is
  where points are spent today (guess: the altar is that, or replaces it).
  (owner, 2026-12-09)
- **Levelling up beyond the terminal.** "Think like elden ring, but the stat
  increases actually change your body". (owner, 2026-11-19)
- **Recorded sound and music.** Recorded or designed samples to replace the
  synthesised stand-ins; music. (project 1; sound spec)
- **First-person hands and holds.** "Re-evaluate how hands/arms interact with
  weapons" in first person: larger and two-handed weapons fill the view, worse for a
  bigger body. Left from the first passes: the rifle's support hand lands near the
  magazine (5 to 8 cm short); the bows' hands not touched. (owner, 2026-12-08;
  side list)
- **Non-humanoid bodies.** Flying creatures, animals, robots, many-legged creatures,
  chimeras, giants, children, any body with its own rig, height or pivots; slimes,
  caustic blood, dragons; the player as a creature. (project 8; creatures spec,
  section 17)

---

## 8. Open questions

Only the owner can settle these.

- **Ticks:** would a tick-based model of time help anything? (open questions)
- Should blood loss decide a fight, or mostly weaken? (open questions)
- Should a lost finger bleed as a one-minute wound? (open questions)
- Should the sword's thrust be a true puncture in flesh? (open questions)
- May either fighter use either rack? Built that way without a ruling. (open
  questions)
- The clone changes weapon at most once per 20 s; the owner's word was
  "proactively". (open questions)
- Should the player be able to yield too (1:1)? (ladder spec, open question 1)
- Should the opponent take a reprieve at its half's racks, or arrive kitted as
  built? (ladder spec, open question 3)
- The creatures' guesses, taken as they stood: undead and skeletons never tire; the
  woman keeps the man's height and joints; prying on any automaton, not only a
  down one; "she" in the log; the spawn mix. (creatures spec, section 18)
- Can the yield come easier? Today it needs plead mode, which needs the opponent
  badly hurt and you standing over it calmly. (project 9)
- The sound pass's calls: held sounds and priorities, the interface's own volume,
  the clone's hearing loudnesses in `noise.js`, the order of the slices. (sound
  spec, section 10)
- The keys (see Quality of life). (open questions)

---

## Considered and not chosen, and set aside

What was turned down stays in `docs/BACKLOG.md`, section "Considered and not
chosen". It is not copied here.

Set aside by the owner, with the reason:

- **Mobs:** "that can wait for a 'real' level". The creatures design's section 13
  lists the seams. (owner, 2026-12-07)
- **The field and ruin:** on ice; the owner wants "sparer/more minimal" places for
  now. Many of the hazards' and arena's items above live there. (ladder spec)
- **The keyed heavy slash crossing high, and the carry-through:** "it's fine as is".
  (owner, 2026-11-20)
- **The dagger and gloves against a mover:** left as they are. (owner, project 12)
- **A near-miss ringing off the clone's carried sword:** accepted as fair. (owner,
  fixups spec)
- **The skeleton's thin forearm** (the humans' shared bones): kept. (owner,
  creatures)
- **Healing after each kill** was picked over healing over time. (owner, stats)
- **A grid bag** for the inventory: turned down; places are on the doll. (owner,
  inventory spec)
- **Firearms** are an experiment and an Easter egg, not the direction. (principles)
- **Not wanted for now by the inventory design:** containers in containers, chests
  in the arena, trading, stacks beyond arrows and rounds. (inventory spec)
