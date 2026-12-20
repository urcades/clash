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

Brought up to date on 2026-12-19 (through PR #199, generation 106): section
0 records what was built since, much of it outside this list, and where the
game turned (the Tower is now its world); four items are cleared and about
thirty are marked partly done or to check; section 9 holds what the recent
threads left open.

| Tier | Items | In short |
|---|---|---|
| 0. Since the list was made | n/a | What 2026-12-11 to 12-19 built, mostly outside this list, and where the game turned. |
| 1. Judge in play first | 11 groups | The flail and the sound pass, unplayed; a few older calls with no verdict on record. |
| 2. Fix-ups | 38 | Things that look or act wrong: tests failing on main, ragdolls passing through, lost marks, gaps in the server's checks. |
| 3. Tuning | 20 | Starting-point numbers never tuned, and constants that should be knobs. |
| 4. Small improvements | 70 | Finishing touches: a missing look, a missing case, the clone not doing what the player can. |
| 5. Quality of life | 13 | Controls, readouts, menus and keys. |
| 6. Larger additions | 37 | New mechanics inside the systems we have. |
| 7. New projects | 7 | Ideas big enough for their own design conversation. |
| 8. Open questions | 12 | Decisions only the owner can make. |
| 9. Left by the work since | 25 | The Tower's next places, its story mode, Shellshock's leftovers, bodies and beasts. |

---

## 0. Since the list was made (2026-12-11 to 2026-12-19)

Brought up to date on 2026-12-19, through PR #199 (generation 106). Most of
the work since 2026-12-11 was outside this list. It is recorded here so the
list stays the one place to see what is done and what is left. Each PR's
details are in `docs/BACKLOG.md`'s status table.

**Where the game turned**

- **The Tower is the game's world** (Ed, 2026-12-18). The modes become places
  in it: Shellshock is a round floor of the Tower (floor 20, the wheel), the
  melee deathmatch is to be another floor, the ring a sunken pit in a ruined
  quarter of the ground town, and the field is to be removed. The Tower's
  story mode (one tower per player, a run with no reset, wounds that last,
  a town as the only safe place, monsters, altars, coin) is specified, not
  built: "The Tower: story mode spec" (Claude artifact, 2026-12-17). Its
  coarse structure is locked (the Broken tower, 96 m floors, 10 bands, the
  cloud deck from floor 21 to 40, the Sea to Sierra land).
- **Guns became a main mode, not an Easter egg.** Shellshock, a guns-only
  deathmatch in power armour, is the most played mode; the Tower itself keeps
  to no guns.
- **The Dwarf Fortress gaps were closed one by one** (review, 2026-12-17):
  grappling, tendons and the feeling nerve, an organ's own material, harder
  blows on the downed, non-human bodies (the dog), crippling over killing,
  more expressive gibs.
- **Two older calls were overturned**: the inventory has carried slots now
  (the grid bag was turned down in 2026-12), and the hub has shops.

**Built outside this list**

- Hits and cuts: instant hits (a page's own blow felt and cut at contact,
  2026-12-11); deeper cuts, slices 1 to 7 (the blow log, edges round bone,
  light cuts through cloth, a swing fits its range, a step back when too
  near, 2026-12-14); blades turned by armour stop, spark and ring (#72).
- Networking and the server: faster networking (#52, #55, #56, #59, #68),
  rewound hits and faster round judging (#71, #87), falls held to their time
  in the air (#70), the deathmatch reset under the 64 MB limit (#75, #115),
  the water grid touching only changed chunks (#102, #107, #110), smaller
  sends (#112), block damage as deltas (#168), level plans as cached files
  (#169), bodies freed from walls (#92), dead fighters' gear dropped where
  they fall (#108).
- The shared Rust core and native bots: slices 1 to 5r (#61, #74, #79), bots
  inside the server for guns and melee (#81, #95), throwing (#114), guards
  (#116), corpses laid at death (#93, #99).
- Shellshock: the mode (#54), bots in modern armour (#80), bots grip guns as
  guns (#67), muzzle flashes (#77), blood on power armour and corpses that
  keep taking shots (#78), near-miss cracks and clicky reloads (#76), hit
  feedback on armour (#111), loot strewn each round (#113), automatic fire
  keeps its cadence (#101); its own 96 m yard (#100) worn and decorated
  (#118 to #126, #139), then a floor of the Tower (#183, #185, #187, #188),
  then the wheel (#196) with the Tower, town, clouds and night lights round
  it (#199).
- Guns: the gun range with magazines and racks of guns (#73, #85); eleven
  modern and energy guns (#86, #90, #91, #94), the beam since taken out of
  play (#105); frag grenades on the body, cooked, thrown or set off by a
  round (#146, #191, #194); bullets bite per-calibre craters into walls
  (#189, #197); grenades dig craters (#161); close heavy rounds spatter the
  wall behind (#159); knockback by true momentum (#151).
- Bodies: crippling (give in with K, desperate one-armed fire, felt wounds,
  bots hunting the downed: #127, #146); expressive gibs (#128); each organ
  its own material and harder blows on the downed (#130); tendons and the
  feeling nerve (#132); grappling, slices 1 to 3 and its hint (#129, #131,
  #137, #140); falls that kill, terminal velocity and a scream on the way
  down (#147, #152); getting up, crawling and the army crawl through real
  poses (#153 to #155); cries shaped by distance, walls and weather (#156).
- Beasts: the meadow and the dog that falls, trots, is petted, bites,
  latches and shakes, a pack that eats the dead, deer to hunt (#133, #136,
  #143, #148, #160, #163).
- The look: hair, faces and beards (#53); 53 outfits on the Look screen and
  as real worn items (#58, #63, #66); the painted look always on (#60, #62);
  light in fog without hard edges (#65); lightning and thunder that light the
  level (#135, #192); a look of its own for each duel opponent (#175).
- Interface: the HUD's bottom bar (#82, #98); R reloads and Esc opens a menu
  (#83); flat death screen, report and match-over card (#88, #106); 1 to 9
  quick-switch (#157); TAB remade as a body-shaped grid (#195); eight carried
  slots, packs by slot, the parcel as a real item (#198).
- The Tower: walk it to the cloud deck (#144); the root city ported in with
  its canal gate, statues, townsfolk, lamps, interiors, skyline and far
  facades (#164, #165, #177 to #182); thick fog that ebbs (#171); snow on the
  town (#184); rain no longer whites out lamps (#186); the hub's talk, a
  smith's shop and a fetch errand (#190).
- Loading: no bare-room flash on joining (#166); faces hidden by neighbours
  skipped (#167); levels built in slices and meshed in a worker, nearest
  first (#170); far chunks drawn simply (#173).

**Cleared from the list below** (taken out, not only marked)

- The deathmatch's "not played by the owner": played since 2026-12-15.
- The bots' helper's cost of 40 % of a core and 500 MB: bots run natively in
  the server (#81, #95).
- Arena selection (section 7): built, and now folding into the Tower.
- Bodies stuck in walls after a shot or a fall (found 2026-12-17): fixed
  (#92).

Partly done items keep their place below with a "partly done" note naming
the PR.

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

- Measured at 60 fps with six fighting and 50 corpses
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
- The image is 194 MB of the 200 allowed (trimmed 2026-12-10). (The bots'
  helper's cost is gone: bots run natively in the server, #81, #95.)
- Laying 50 corpses at once stalls the server and the bots' queued lines are
  then refused as too fast (paint, wraps); a fix was being built 2026-12-10.
  (check: native bots, #93's corpse laid at death and #115's reset may have
  ended this)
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

- Played only as far as the deathmatch plays since 2026-12-15. Changes to
  judge: rain now soaks the bots (the page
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
- A restart drops the bots (new ones come in, tallies kept) (check: native
  bots since #81); a human page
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
  torch-halo shots showed faint streaks on a tower. (slices 6, 3, L3) (partly
  done: light in fog lost its hard edges, #65; snow settles on the Tower
  town, #184)
- None of the weather sounds were heard by ear (thunder came with lightning,
  #135, #192); 60 fps never measured in a visible
  window (every builder's pane was hidden).
- Over budget, briefly: turning the wind's direction remeshes drifts at about 10 ms
  a worker step for 12 s; a very heavy bleed in rain about 3 ms a worker step.
- Rain no longer pools in hollows at all (#117 took the puddles out; rain
  everywhere cost 27 ms a step); the ground only looks wet. Lying snow is a shared amount, only touched columns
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
  (partly done: gun cracks and reloads retuned, #76; cries shaped by distance,
  walls and weather, #156; the sound and interface sliders moved into TAB, #82)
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
  matter; side list: ranged part 3; status) Threads since 2026-12-17 also
  found these failing on main: `dm::tests::a_blow_is_checked_where_the_target_was_when_the_attacker_saw_it`,
  `connect_gets_full_state` (tuning count), `seed_writes_every_material`,
  `the_kind_and_undead_lines`, and three dm/wire lib tests (2026-12-19).
- The page's digest of the yard differs from the server's (counts match).
  (level loading, 2026-12-18)
- A deploy that bumps the save format still wipes the floor and everything lying on
  it. (project 6, persistence) Since 2026-12-17 a bump moves the old store
  aside (`*.v<old>-<secs>`) instead of failing to open it (#142); nothing is
  carried over. This matters more now that the Tower is to keep a run.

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
  part 3) (partly done: rounds bite real per-calibre craters into walls, #189,
  and bots' and others' rounds bite too, #197; the bites are still the page's
  own, so a reload or a new joiner loses them: bullet bites slice 2)
- A round meets a block at its muzzle speed, not the speed it arrived at, so a
  rifle round through stone at range is judged too hard. (side list: ranged part 3)
- A throw the server refuses: a mace and a morning star, one in each hand, seemed to
  fly and stay in the hand (2026-12-06). Not reproduced; the page now names the
  refusal's reason, so watch for it. (side list: throwing)

**The server's checks**

- The server does not know the walls: only the browser cuts a swing short, and a
  blade that starts inside a wall is not stopped. (project 3; side list) (check:
  the arena's slices may have given the server the place's blocks; the native
  bots' live contacts do meet walls, #95, but only for bots)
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
- It never puts on a pack or loots. (project 6, inventory) The deathmatch bots
  don't pick anything up either: not the guns and ammo strewn each round
  (#113). This is the scavengers' and thieves' mind in the Tower.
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
  broken ribs or skull. (side list: blood; side list: project 12) (partly done:
  native bots feel their wounds and give in when hopeless, #146; bots hunt
  the downed, #127; the clone and bots grapple, #140)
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

**Inventory** (check each against #195 and #198, which remade TAB and gave the
body eight carried slots and packs by slot)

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
  Each organ has its own material now (#130) and spills are bigger (#128),
  but the colours still wait (they would move a pinned look). Tendons and the
  feeling nerve have colours of their own (#132).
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
  1.2 and 2 m. (side list: arena slice 1) (partly done: ladders climb, #125;
  bodies crawl and get up through real poses, #153 to #155)

**The place and hazards**

- Spikes strike only falls, not a walk or a push into them. (side list: hazards)
- Items and pieces do not float, and do not look wet. (side list: hazards)
  (partly done by weather slices 2 and 7: oil on water floats and burns; open
  ground looks wet in rain)
- Fire: braziers and candles burn contained; burnt timber is gone, not charcoal; no
  embers; a pot on its shelf does not break. (side list: hazards) (partly done:
  energy hits leave glowing embers and scorch, #91; the flamethrower's oil
  lingers and burns, #90)
- Mechanisms: turning parts stay solid where built; the wheel's paddles carry no
  one; doors cannot be barred; the chandelier does not scatter its candles. (side
  list: hazards)
- The place does not mark thrown things; edge bites in blocks only in clicked
  swings. (side list: arena slices 4 and 5) (partly done by fix-up 8: every
  swing's blow on a wall or floor is now heard and leaves a scratch, dent or
  scrape; these are the page's scuffs, not bites taken out of the block;
  rounds bite real craters since #189, grenades dig bowls since #161)

**The ladder**

- A spared opponent waiting in its half stands frozen (it does not sit or wrap its
  wounds); walking out it may stop to pick a weapon up. (project 9)
- Blood on the opponent's weapons is not kept. (project 9)
- The after-fight report is unchanged (the run's lines are on the death screen).
  (project 9) (partly done: both flattened to the bar's type, #88; repeated
  lines like "A hard fall on the X: bruised." are not merged yet)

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

- No carried-weight line in TAB. (project 6, inventory) (check: #198 weighs
  what is carried against the body's muscle)
- The weight readout is the weight at spawn: it does not change as a body loses
  parts or at the terminal. (side list: stats; project 9)
- The terminal shows figures, not what a point will make them. (project 9)
- The chooser shows the suits as a row of names. (side list: items as matter)
- The default, slight, emaciated and muscled bodies look alike front-on in the
  chooser. (side list: stats)
- The automaton's pry has no progress on the HUD and no reach check. (side list:
  creatures)
- A debug readout of the player's figures sits at the lower centre edge: remove it
  when the game leaves the test arena. (side list: stats) (check: the HUD bar,
  #82, put your figures in its lower left)
- The backtick menu's change of frame, muscle or fat is a full rebuild that wipes
  wounds and starts the life's growth over. (side list: stats)
- `R` clears the spared opponents' waiting rows. (project 9) (guess: may be wanted
  as is)

**Keys**

- Nobody has allocated keys across what is left (a wrap key, suit cycling, test
  aids). Taken since: R reloads and Esc opens the menu (#83), 1 to 9
  quick-switch (#157), K held gives in (#127), E with a hand's button grabs
  (#129), U hones. `CLAUDE.md` lists I, M, O, U, Y and digits as free; `BACKLOG.md` says O,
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
  (partly done: magazines are items with real rounds in chest-rig pouches,
  #73, picked off racks, #85; a grenade on the body goes off when shot, #146.
  Not yet: a magazine shot or battered)

**Armour**

- "Ideally the armor grows with the evolving body as stats increase": a worn suit
  re-fits to the grown body, keeping its wear. (owner, 2026-12-07)

**Bodies and blood**

- Healing over time, or by rest or bandages (set aside when healing after each kill
  was picked). Fire and cauterising, undesigned. (side list: stats; project 5)
  Reopened by the Tower: wounds last a run and an inn's night mends them
  (Tower spec, 2026-12-17). Energy wounds are cauterised already (#86).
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
  2026-12-06; side list: arena) (partly done: ladders, #125; crawling, #154,
  #155. The Tower spec adds placed ropes and deployable ladders that stay
  for later adventurers)
- Structural stress ("later for sure"): knocked-out blocks as rubble, pieces that
  topple. (owner, 2026-12-06; side list: arena) (partly done: grenades dig
  craters and the ground sinks, #161; cages fall with their chains, #161)
- Moving surfaces. (project 10; side list: arena)
- A deliberate shove off a ledge. (side list: arena)
- Loose pieces of the place as improvised weapons. (side list: arena)
- Falling onto another body. (side list: arena slices 2 and 3)
- No knock-down on ice. (side list: hazards) The game has temporary
  knock-downs now (a wrestling throw, #131; getting up through real poses,
  #153), so this is smaller than it was.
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

- **The practice arena.** (partly done: the gun range, #73; the meadow,
  #133; walking the Tower, #144) No enemy, hazards kept, "to dial in all kinds of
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
  (owner, 2026-12-09) The Tower spec now has altars strewn through the tower
  for lasting gains (2026-12-17).
- **Levelling up beyond the terminal.** "Think like elden ring, but the stat
  increases actually change your body". (owner, 2026-11-19)
- **Recorded sound and music.** Recorded or designed samples to replace the
  synthesised stand-ins; music. (project 1; sound spec)
- **First-person hands and holds.** "Re-evaluate how hands/arms interact with
  weapons" in first person: larger and two-handed weapons fill the view, worse for a
  bigger body. Left from the first passes: the rifle's support hand lands near the
  magazine (5 to 8 cm short); the bows' hands not touched. (owner, 2026-12-08;
  side list)
- **Non-humanoid bodies.** (partly done: the dog that bites, latches and eats
  the dead, and deer to hunt, in the meadow, #133 to #163) Flying creatures, animals, robots, many-legged creatures,
  chimeras, giants, children, any body with its own rig, height or pivots; slimes,
  caustic blood, dragons; the player as a creature. (project 8; creatures spec,
  section 17)

---

## 8. Open questions

Only the owner can settle these.

- **Ticks:** would a tick-based model of time help anything? (open questions)
- Should blood loss decide a fight, or mostly weaken? (open questions) (partly
  answered: Ed likes the crippling that emerges in Shellshock, and heart hits
  still bleed out, his pick in #87)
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

## 9. Left by the work since

What the threads of 2026-12-11 to 2026-12-19 left open. Grouped by area;
each says what kind of work it is.

**Making the Tower the world** (thread "Make the Tower the game's world")

- The melee deathmatch as its own Tower floor, revamped. (first pass
  built: the hall stands on floor 12, the King's Guard's barracks, inside
  the Tower's arched wall under a torn ceiling; bridges and planks over the
  moat, eight hollow barracks with roofs you can climb, pells and braziers,
  spawns 13 to 24 out on the floor; tools/hall-floor.py writes
  hall-floor.txt. The Mausoleum is the second melee floor (floor 13,
  place `crypt`, tools/crypt-floor.py from the town-map diorama's floor B:
  burial pillars with faces, the ossuary shaft, saints' enclosures, angel
  and skeleton statues, the gallery, a graveyard to the wall); the melee
  match is two matches (`dm::Floors`, stores `deathmatch` and
  `deathmatch-crypt`): a page plays where it has a seat, else where people
  are, else the next floor in turn. Left: more cover and detail on the
  hall's outer floor; a way to pick a floor on the title; tuning from play)
- The ring and the 1v1 arena as a sunken pit in a ruined quarter of the
  ground town, terracotta and patina. (first pass built in the Tower
  place: the Pit at (0, -272), tools/tower-pit.py, 18 brick terraces down
  to the ring at -8.6 m with the ring's own walls and gates, a broken
  arcade, the bronze king fallen, the cistern house; tower-city.mjs carves
  the basin. Bouts are fought there now. New Game enters the Tower town
  (`/?tower=1&new=1`, body, look and kit chosen there, on Hall Square):
  the Pit is found while playing, not pointed to (Ed 2026-12-19: every
  mode built into the Tower's world leaves the title, the Tower is the
  entry point; `&at=pit` still starts a check on its rim); body 2 is your opponent at the ring's
  far gate (the tower's `clone` mark; no longer a dog at the hub's gate)
  and fights while you are inside the ring's square. The old ring place
  is retired from the title (still the server's default place). Left: the
  ladder's terminal, bell and portcullis in the Pit; the guild and night
  pits; the Cistern ring below; removing the ring place)
- Remove the field (`DUEL_PLACE=field`) entirely. (clean-up, not started)
- Where the gun range and the meadow go. (partly done, 2026-12-20: the gun
  range's duels are the Shooting Gallery's now, the Scavenger crews' night gun
  yard to the death in the Rag Warren, tools/tower-gallery.py, fought in the
  town as the Pit's are: by day a crewman bars the gatehouse; after dark take
  a gun off the crews' table (`gallery 1 <gun>`, game/src/gallery.rs), step
  into the lane and the Pit's opponent is brought over armed; walk off and it
  goes home with its sword. Off the title. Left: no ladder, bell or terminal
  there (the range page keeps them); lent guns are kept when you leave; your
  sword is put down at your feet when you take a gun. The meadow: Ed wants it
  a long, dramatic way from the town, rolling green or yellow hills by season
  and weather, the Tower looming in the distance through the clouds; not
  started)
- The sanctioned Pit by day: dulled blades, knockouts only (Ed 2026-12-20,
  a follow-up)
- The title leads with the Tower. (small)
- Walking between the places, later. (larger)
- The wheel: the old yard's worn detail (statues, capitals, vaults and iron,
  the garden, candles, wear paint) went with it (#196) and is not on the
  wheel yet; tuning from play; a floating rail near the garden hole. (small
  to medium)

**The Tower's story mode** (spec 2026-12-17; nothing built)

- The master plan: a coarse whole-tower model in the repo (2 to 4 m cells,
  which parts are enclosed, caved in, floating or open), then floor design
  inside it. Spec slices: 0 measure a bare 96 m drum, 1 one climbable floor,
  2 run and tower stores plus the town, 3 five floors with monsters, 4
  wounds and trade, 5 placed ropes and ladders, 6 the top and the descent,
  7 across runs.
- The first span's 24 quests, the maiden's rescue, five factions, three
  human enemies (scavengers, thieves, stalkers): written ("The first span:
  lore and quest threads", Claude Doc). Ed: build quests only once floors 1
  to 4 are laid out. The doc's open questions are unanswered.
- Monster minds (skeletons, undead, orcs, automata, beasts) and human
  enemies that fight like the bots; coin as weighted items; altars; the inn.
- Streaming nearby chunks: designed, parked by Ed until the Tower grows past
  today's limits. The first look still hitches while far cubes simplify on
  the main thread (#173). Merging flat runs of faces is parked off by
  default (draft #176).

**Shellshock and guns**

- The beam gun, out of play since #105 (a bot's beam froze the match); to
  be redone.
- Bullet bites, slice 2: the server keeps bites (joiners and reloads see
  them) and rounds go through holes; slice 3: worn blocks weaken.
- Bots pick nothing up (the strewn loot's counts are guesses to tune), and
  don't throw grenades.
- A hit marker that tells armour from flesh.
- Other players' reloads are not heard.
- The gun range: no scopes, suppressors, lights or shell carriers; the
  opponent keeps off the racks.
- Server costs still open: the bots' own frame cost, the fourth player's
  roster pause (#102); a step over a big flood is slow (#110); the first
  reset after a restart rewrites every changed item's voxels, about 9 s
  (#115). The hot lane (draft #97: the match no longer waits on its own
  writes) is not merged.
- Native bots: both cores (slice 6f); cowering, loose pieces settling, heat
  and paint lines are the page's only (#95).

**Bodies and beasts**

- Rolling over while prone (needs a root yaw offset through motion, `dm-at`,
  pieces and the Rust core).
- Grappling, tendons and the downed bonus: built, not yet judged in play;
  the grappling minds' `MIND_*` knobs to tune.
- Beasts: about half of a dog's gnaws on a corpse miss; a beast's parts are
  named as a man's ("left hand"); seams show at the shoulders and hips; more
  kinds (wolves, boar, monsters); eating that feeds nourishment and growth
  (Ed's idea, 2026-12-18).
- Wound marks on the HUD's small body not seen in play (#82).

**The look**

- Outfits are cut for the default man's body; cold ignores outfit items; the
  Look screen lacks the 16 newest outfits (#63).
- The cosmetics sandbox's clothing over armour (draft #51) and the painted
  diorama's corner shading and soft edges (draft #57) stay experiments.

---

## Considered and not chosen, and set aside

What was turned down stays in `docs/BACKLOG.md`, section "Considered and not
chosen". It is not copied here.

Set aside by the owner, with the reason:

- **Mobs:** "that can wait for a 'real' level". The creatures design's section 13
  lists the seams. (owner, 2026-12-07) The Tower is that level now: its first
  span names scavengers, thieves and stalkers that fight like the bots.
- **The field and ruin:** on ice; the owner wants "sparer/more minimal" places for
  now. Many of the hazards' and arena's items above live there. (ladder spec)
  Ed, 2026-12-18: remove the field entirely. Items that live only there (the
  cistern, the lift shaft, the bridge, the stream) retire with it.
- **The keyed heavy slash crossing high, and the carry-through:** "it's fine as is".
  (owner, 2026-11-20)
- **The dagger and gloves against a mover:** left as they are. (owner, project 12)
- **A near-miss ringing off the clone's carried sword:** accepted as fair. (owner,
  fixups spec)
- **The skeleton's thin forearm** (the humans' shared bones): kept. (owner,
  creatures)
- **Healing after each kill** was picked over healing over time. (owner, stats)
- **A grid bag** for the inventory: turned down; places are on the doll. (owner,
  inventory spec) Overtaken 2026-12-19: Ed asked for eight carried slots and
  packs that add slots (#198).
- **Firearms** were an experiment and an Easter egg, not the direction.
  (principles) Overtaken: Shellshock, the gun range and eleven modern guns made
  guns a main mode (2026-12-15 on). The Tower itself keeps to no guns (at most
  a crossbow, musket or slow single-shot rifle).
- **Not wanted for now by the inventory design:** containers in containers, chests
  in the arena, trading, stacks beyond arrows and rounds. (inventory spec)
  Trading has come in with the Tower's hub: a smith's shop (#190) and packs
  sold at the outfitter (#198).
