# Backlog: what could be built next

Reshaped 2026-11-17 with the owner, after stage 3E. Ideas are bundled into
projects; each project can be designed and built on its own. Nothing here is
scheduled unless it says so.

Where the detail lives:

- `docs/FEEDBACK.md`: the owner's dated log of ideas, in their own words.
- `docs/backlog/2026-11-17-full-inventory.md`: every recorded idea, gap and
  open question with citations (about 1,700 entries, duplicates kept).
- `docs/backlog/design-*-notes.md`: notes the design sessions left each other.
- `docs/superpowers/specs/`: the designs named below.
- `docs/HANDOFF.md` section 15: what 3E left open.

Built so far: the arena and voxel bodies, cutting and severing, six weapons and
the rack, cameras, eyes, the mortal player, grips, clash, block and parry, dash
and wind, two hands, materials and weight, shields, sheathing, the respawn, the
clever clone, the second rack and finishing blows; since the reshape: sound,
more weapons, the force model, stats, blood, pain and the insides, items as
matter and the armour stand, the bow and throwing (projects 1 to 7), the arena
and its hazards and living place (project 10, both parts), readout and bodies
on the ground (project 11), creatures (project 8), fix-ups (project 12), the
weapon lab (project 13), firearms, the longbow and the crossbow (project 7, part 3), the
flail (all five slices) and a clearer first-person view; persistence, ranged
grips and aiming, the clone's armour tactics, throwing knives and javelins
(ranged complete), weapon damage and armour finished, the true inventory (all five slices),
and the opponent and the loop: the ring and the arena ladder (project 9;
see the status just below).

---

## Status at a glance (checked 2026-12-08, 15:15 UTC; deploys and the latest projects to 2026-12-10)

Read this first. Checked against every merged pull request (#1 to #47) and
every thread in the project, finished or not. "Live" means deployed to
https://clash-49axq.bog.run; nothing below has been played by the owner as a
whole yet.

**Done and merged** (all on main):

| PR | Work | Live |
|---|---|---|
| #1 | Firearms slice 1: the pistol, a round in a body | generation 26 |
| #2 | The weapon lab (project 13), slices 1 to 5: voxel matter, `/lab`, templates, test bench, all 20 melee weapons ported to weapon files | generation 27 |
| #3 | Weapons batch 2: épée, ice pick, pickaxe, glaive, colossal sword | generation 26 |
| #4 | Pistol fix: it fires, holds its aim, has a pistol's shape | generation 26 |
| #5 | Guns made realistic: through plate up close, hollow points, heavy blood | generation 27 |
| #6 | Firearms slice 2: bullet holes, chips, ricochets, rounds through planks, bone fragments | generation 27 |
| #7 | Firearms slice 3: the revolver and the rifle | generation 27 |
| #8 | The flail design (spec only, approved) | n/a |
| #9 | Firearms slice 4: the clone takes up guns and fires them | generation 27 |
| #10 | The longbow (ranged part 3, slice 5a) | generation 28 |
| #11, #12, #14, #17, #18, #24, #35, #39, #47 | Backlog updates (#17 added this table; #18 brought the items-as-matter leftovers up to date; #39 marked project 6 complete; #47 marked the ladder live) | n/a |
| #13 | First person: the clear centre (upper arms hidden, own arms and items dithered near the eye) | generation 28 |
| #15 | Flail slice 1: the chain, seen (flail and chain morning star, head hanging on a simulated chain) | generation 29 |
| #16 | The crossbow (ranged part 3, slice 5b): spanned, held, loosed at full speed (it looses ordinary arrows; bolts not built) | generation 30 |
| #19 | Persistence (project 6): dropped items, weapon debris and corpses never vanish; severed pieces kept up to 4,000 (`sever.max_pieces`, was 64); the `pieces` frame sent as changes only (`pieces~`) so a full floor stays cheap | generation 30 |
| #20 | Ranged grips and aiming: guns gripped as guns, bows held as bows, a crosshair, F to aim and zoom | generation 30 |
| #21 | The clone's armour tactics: plate's gaps (armpits, inner elbows, backs of knees) by your pose and its bearing; battered pieces struck again | generation 30 |
| #22 | Throwing knives and javelins on the rack, thrown with Y (ranged part 3, slice 6a; no strap, carrier or bolts yet) | generation 30 |
| #23 | Weapon damage slices 1 to 3: lighter when broken, the browser's reach and weight follow the worn weapon, debris falls where it broke | generation 30 |
| #26 | Weapon damage slices 4 to 7: thin blades snap and bone marks edges, stone scuffs, broken-off ends taken up, the whetstone (U) and the anvil (E) | generation 31 |
| #25 | Armour finished (project 6): pieces knocked loose (straps cut when one blow tears or dents 15 % of a piece, `armour.knock_pm`; a blunt blow on plate past `armour.knock_units` per 1000 of the piece's voxels: a charged mace takes off a light helmet or a vambrace, a sledgehammer a heavy helmet or a light cuirass); stands refill a place left empty 60 s (`armour.refill_ms`); either body takes from the other's stand (E at its mannequins; what it wore of that kind drops at its feet); armour's mass holds a body against a parry's knock-back and a guard's push; a loose pair goes on in one drag; strap time per kind (helmet 1 s, cuirass 3 s); fixed a server panic when a spiked head met plate | generation 31 |
| #27 | Inventory slice 1 (project 6): places on the body: the right hip, the back strap, small things (knives, rounds) in the belt pouches beside the rolls; Q falls back to them; TAB drags; save format 86 | generation 31 |
| #29 | Inventory slice 2 (project 6): the quiver as a thing you wear: 20 arrows (10 to start), on your back where the arrows are drawn; on the rack it goes with its bow, and taking the bow puts it on you; take it off, drop it, put a lying one back on from TAB; 20 loose arrows lie at the foot of each rack wall for E; save format 87 | generation 32 |
| #28, #30, #31, #32, #33 | Ideas logged in the side list, not designed or built: weather (#28); firearm quality of life, an automatic reload and gun sounds (#30), with on-body magazines (#32); arena selection, a square chamber, the ruin for weather and a firearms arena (#31), with modern gear for that arena (#33) | n/a |
| #36 | Idea logged: a practice arena with no enemy, for movement, hazards, the first weather tests and maybe NPCs (under arena selection) | n/a |
| #40 | The opponent and the loop (project 9) designed: the ring and the ladder (spec only, approved) | n/a |
| #41 | The ladder, slice 1: the ring (the old square inside a walled ring with two staging halves) is the default place, `DUEL_PLACE=field` for the ruin; every run starts slight | generation 33 |
| #42 | The ladder, slice 2: the loop in the ring (portcullis gates, the bell, the reprieve; each rung's opponent by kind, figures, armour and skill; no rack trips) | generation 33 |
| #43 | The ladder, slice 3: the terminal (E in your half opens a panel; each win banks 3 points for muscle, endurance or speed; the body re-forms at once) | generation 33 |
| #44 | The ladder, slice 4: temperament and openings (the clone presses on your wrapping, reeling or blood-blinded eyes; its boldness in the ring rises with size, reach and armour and falls with hurt and wind) | generation 33 |
| #45 | The ladder, slice 5: mercy (a pleading opponent left alone 5 s yields, walks out through its gate and waits in its half; it returns 1 to 3 rungs later, scars and all) | generation 33 |
| #46 | The ladder, slice 6: lasting marks and the run report (blood stays on your weapons through a reload; the death screen shows the run; ten best runs under the chooser) | generation 33 |
| #34 | Inventory slice 3 (project 6): the pack: two lie by each rack, put on from TAB in 2 s, worn on the back; holds things by their voxels (6,000, about two swords and a mace), each reach in or out 1.5 s, dragged in TAB; what is in it goes with it when dropped; save format 88. Also fixed: arrows and hung gear shared drawing slots (some hip, back and quiver things and the racks' loose arrows went undrawn); the server tests follow slice 2 | generation 32 |
| #37 | Inventory slice 4 (project 6): what you carry off your hands (stowed, back, hips, pouches, the pack and what is in it) slows your walk at `gear.burden_pm` (250, as armour's), and counts in falls and in the water; looting: a weapon lying at your feet shows in TAB and drags into a hand, or through a free hand onto a place or into the pack | generation 32 |
| #38 | Inventory slice 5 (project 6): the clone uses the gear: a one-handed weapon it would give up for another goes onto its right hip first, and it draws from the hip or back strap when disarmed or after a throw; sinking, it sheds a pack before its plate; its quiver and the rack's loose arrows already work for it by the same rules | generation 32 |
| (no PR; `claude/flail`, pushed to main) | The flail, slices 2 to 5 (project 2): hold to spin the head up and release to throw it, the thrust jabs the haft; the head strikes by its own mass and speed, held by the server to the fastest the arm can whirl the flail; the chain wraps a blade or a shield's rim and the head lands behind; the `flail` template, the chain drawn and read out and a spun test in the lab | generation 34 |
| #49 | Fixed the freeze on hitting or killing an opponent: the sound pass gave two functions one name (`breaksHeard`), so a rib or skull break threw inside the game's frame and no frame came after it. The bone cracks are renamed (`bonesHeard`) and guarded, and a throw in a frame now costs that frame only (logged once a second) | generation 36 |
| #53 | Body cosmetics: hair (loose, painted tight styles, thick tails and plaits), a fringe, hair colour, skin tone, eye tint, beards; a Look step on the new-game screens (`look <body> <code>`, kept as `body.<id>.look`); the clone and bots draw a look from their figures; hair falls with the head or a cut scalp and clears beside a helmet. Clothing over armour still in the sandbox (#51) | not yet deployed |
| #76 | Shellshock, slice 1: a guns-only deathmatch (S on the title, its own match at `/shellshock`, `mode=guns`). Everyone wears the new power armour (suit 6, `power-armour`: a black ceramic shell over an aramid backing, two new item materials with real masses); three kits (trooper with the rifle, gunslinger with the revolver, pistoleer with the pistol), bots included; the hall racks are emptied. Ceramic shatters: a round that meets it breaks a disc of the same piece out (`armour.shatter_mm`, 45 mm) and cracks a ring around it, thrown as black chips with gold fibre. Pistols and revolvers are stopped by fresh ceramic and wound through a broken patch; the rifle goes through and takes limbs off. From Blocks: a round leaves within a cone that blooms on held fire, widens on the move and tightens aimed (`spread_mrad`, `bloom_mrad`, `bloom_most_mrad` on each gun row; the player and the clone share it); a pump shotgun (8 pellets a shell; the breacher kit) and a 60-round carbine (the ranger kit); every page sees the others' rounds as tracers (`dm-fire`); rounds meeting the room have their own rate (`MEETS_PER_SECOND` 96). Blocks' rewind already holds for rounds (deathmatch blows are checked where the target was) | not yet deployed |
| #52, #55, #56, (this PR) | Faster networking and fixes after the owner's deathmatch plays: smaller stream and join, 60 Hz poses, adaptive puppet delay (#52, gen 12); bots on a fixed 50 ms beat and late poses glide (#55, gen 13); bots' helper hot spots cut, knob `dm.bots` (#56, gen 14); a backlog keeps each body's newest pose, shots judged by arrival with 40 ms jitter allowed, joining lands only its own rounds, looks no longer reshuffle (#59, gen 15); the bots' helpers run below the server's priority so hits are judged at once (this PR). See "Faster networking" below. |
| #60, (this PR) | The painted look: each voxel's colour nudged and mottled by noise fixed to the thing (bodies by their own cells, the place by its 20 mm cells and pattern), painted light (cool shadows, warm light), and a painterly screen filter (generalised Kuwahara) drawn off screen as the air is. Always on, no switch (the owner, after #60's `0` key). Chosen from the diorama (#57, not merged), where corner AO and soft edges also looked good; those need per-face neighbour data the game's meshes don't carry yet. | not yet deployed |
| #64 | Bots over both cores: the deathmatch bots shared between two helper processes (`CLASH_BOT_HOSTS`, default 2; each helper plays its share on its own socket, a bot kept on its helper while it lives); bots find their way again at most 10 times a second; armour wear and loose arrows worked out once, not per bot per frame. Locally each helper costs about 70% of the one helper a frame, so a CPU-bound box gets more bot frames a second; two helpers use about 1.6x the CPU in all and ~680 MB each. | not yet deployed |
| #76 | One bots' helper again by default (`CLASH_BOT_HOSTS` unset = 1): live after #64, two helpers ran ~8-9 updates/s each, as before, for ~46% more CPU (each still runs the whole world on two burstable cores). | not yet deployed |
| #67 | Guns held as guns by other bodies in the match: a puppet's gun (bots, other players) laid along its head's look while its trigger hand grips it (`puppetGun`), not drawn upright in the sword carry. |
| #76 | Deathmatch arena reset fixed: a long match's corpses (about 0.45 MB of writes each) took the reset's one transaction over fold3's 64 MB limit, so every reset failed live from 2026-12-16 12:08 UTC and the arena was never made fresh. The reset now clears corpses and cut pieces (a few per transaction) and the arena's marks, changes, weather grid and harms (20,000 rows per transaction) ahead of its own transaction (`dm::clear_ahead`, `bodies::clear_loose_ahead`). | not yet deployed |
| #73 | The gun range, slice 1: a single-player gunfight arena on the ring's loop (`/?range=1`, G on the title): a 24 m by 72 m lane with stone and timber cover inside the ring's corridor, your gate, bell, terminal, rack and stand at the south end; the opponent comes with a gun by rung (pistol, revolver, then any gun) and its suit climbs into power armour from rung 7; your stand hangs power armour too; you choose a gun kit. Its own arenas (`{data}/arenas-range`) in the same server, whatever DUEL_PLACE says. Clone minds hold a long place's z (`Place.zMore`); in a long place the clone keeps 8 to 32 m off and fires from 90 m. Magazines (slice 2) not built yet. Slice 2: magazines (pistol, rifle, carbine) are items with real rounds in up to six chest-rig pouches drawn over the armour; a reload changes to the fullest, the old one goes back in its pouch (empty: dropped); the ammo crate by the terminal fills the rig for the gun in hand; revolver and shotgun keep loose spares. | not yet deployed |
| (this PR) | Muzzle flashes: every shot (yours, the bots', other players') throws a white-yellow burst of light a little ahead of the barrel for 45 ms, drawn at least one frame; it lights the place, bodies and the fog as a flame does (FireLight kind "muzzle", power 4, reach 14 m, by the round's energy), a shotgun's pellets one flash. Your own at 0.2 of that (in dense fog a flash at the eye whites out the screen). | not yet deployed |
| #74 | Shared Rust core, slices 5k to 5q: the swing's posing (Attack), the clone's trial of a blow, its gear, blade, feet, sense of edges, dressing at the stand and hazards, all in the core (`crates/core`), each exact against the old JS; no change in play | not yet deployed |
| #79 | Shared Rust core, slice 5r: the clone's whole mind (feet to hazards) crosses to the core in one call a frame (`Core.think`); the same lines sent as before; Guard and the bot's view stay the page's | not yet deployed |
| #71 | Shellshock: a bullet's damage shown at once on the shooter's page: the struck body flinches, power armour's shattered ceramic disc goes and throws chips, bare flesh shows the round's channel and blood; the server's reply and changes settle it (or 1.5 s). | not yet deployed |
| #76 | Gun sounds: a round passing near you cracks (a sharp double snap for a supersonic round, louder the nearer it came, heard within 4 m) then zips away falling in pitch, instead of the old faint tick; a shotgun's pellets are at most three cracks. Reloads are clicky and about three times louder: the magazine release, the mag sliding out and clattering on the floor, a full one seated with a hard clack and the slide or bolt racked home; the revolver's latch, ejector and empties, each round clicking in, the cylinder snapped shut; the shotgun now has its own feed (shells thumbed into the tube, the pump racked) instead of the revolver's. Other players' reloads in Shellshock are still not heard (reload lines are not sent to other pages). | not yet deployed |
| #76 | Light in fog without hard edges: a torch's shadow in the air was read once per view ray (a ray got all of a flame's glow or none, so big hard-edged cones and planes cut through the fog); now it is read at each step of the ray. In thick air a shadow in the air (torch or moon) is blurred and partly lit again (light scattered many times over: `AIR_BLUR`, `AIR_REFILL` in render.js), none of that in clear air. The fog's density is unchanged. | not yet deployed |
| #76 | Outfits in the game: the cosmetics sandbox's 36 outfits (ancient, sword and sorcery, tactical in five camos, insurgents and response team, flight and EVA suits, eight power suits) with kit (none, light, full), cloth dye and trim, on the Look step and in the look code (now up to 40 bits). Drawn only (`game/client/outfit.js`): the kit's real armour goes over it (an outfit's voxels on a worn piece are left off), it falls with a cut part, and an outfit's helmet clears hair. Six new item materials (bronze, scale, fur, straw, polymer, glass) that nothing is made of yet. Fixed: a chosen look never reached the page (the `kind` feed now wakes on `tuning`). Tourniquet and vanguard pauldron fixed. The warlord's and bikinis' borrowed game plate is left to the kits. Open: outfits give no protection or weight yet | not yet deployed |
| #76 | Outfits as items: all 52 sandbox outfits (757 items, rounds 5 to 12, the plain and bronze/brass armours included) as real worn armour (`crate::outfits`, catalogue `game/models/outfits.txt` from `game/tools/outfits-catalogue.mjs`): each item a `Place::Armour` piece of its own materials (blows, weight and wetness as armour; its mass the sandbox's), the game's cloth, mail and plate pieces an outfit wears made for the body, refinished plate recoloured. Not in play: only the test line `outfit <body> <name>` (none: off) dresses a body. Open: cut for the default man's body; cold ignores outfit items; the Look screen lacks the 16 newest outfits | not yet deployed |
| #76 | Visor-rig (sandbox round 13): a 53rd outfit, wearable as items (`outfit <body> visor-rig`) and on the Look screen (outfit 36) | not yet deployed |
| #76 | Blades turned by armour shown: when worn armour turns an edge or point (most sword hits on plate), the blade stops there and springs back, sparks fly off the armour and it rings. The striker's own page shows it at contact when its guess says the armour holds; the server's `struck` reply now carries ` t <pm>` (when it turned) and a `glanced` frame (where) goes to every page, so other players in the deathmatch see and hear it too. Arena and deathmatch alike. | not yet deployed |
| #76 | No run of full-force landings: the server judged every pose that came back down after one higher up as a fresh fall from that height, so poses jumping about (two pages on one body, a backlog) struck ~20 maximum-force landings in 3 s and killed a fighter live. A fall is now held to what gravity (`move.sv_gravity`) allows in the time the body was seen in the air, plus 150 ms for jitter (`falls::most_drop_mm`); real falls are as before. | not yet deployed |
| #81 | Shellshock's bots run natively inside the server (Rust core, slice 6: `crates/bots`, `game/src/native_bots.rs`), not in the node helper that starved the server: ~4-5 ms of CPU a bot frame locally vs 75-110 ms. Melee keeps the helper; `CLASH_BOTS=node` puts Shellshock back on it. Open (6e): live contacts, bad-fall limp/ragdoll, knock-downs, corpses, melee; arm poses close, not exact | deployed gen 31 |
| #82 | The in-game HUD in Blocks' minimal way (`client/bar.js`): no panels; the lower right lists what you carry as rows (place, name, rounds / magazine size, a white silhouette from the item's own voxels; gold mark and rule on what is in hand, the rule filling on reload; magazines as pips on the rig row); the lower left is you (a white body with hurts and wounds, a one-line rung, the felt log, your figures), both corners on one 22 px row grid. Sound and ui sliders moved into TAB. Open: wound marks on the small body not yet seen in play | live, generation 32 (main 33c4932) |
| #83 | R reloads a gun (a press; it runs to the end, R again or a click stops it), E stays take/put/use; Escape opens a menu (`client/menu.js`) with Start again (the old R reset: arena, ladder, range; not in the deathmatch) and Resume; death screens say press Esc. Fixes hold-E reloads lost to anything E could take nearby and to network jitter (server lets 250 ms by: `RELOAD_GRACE_MS`) | live, generation 33 (main 081f751) |
| #87 | Judging a round is faster (late Shellshock deaths): the cavity a round tears looks only at the struck part's intact voxels, and hot per-blow maps use a fast hasher (`game/src/fxhash.rs`) instead of SipHash. A rifle round into power armour: 61% fewer instructions, identical wounds. The server logs `shots: waited … · checked … · judged …` every 10 s. Heart hits still bleed out (Ed's pick) | not yet deployed |
| #86 | Modern guns, slices 1-2b: seven bullet guns (sniper with 6x zoom, gatling with spin-up, two-handed hand cannon, 3-round burst rifle, drum LMG with a long reload, slug gun, fast SMG; kits 10-16), the charge pistol on a recharging battery (taps vent, a held 1.2 s overcharge homes and costs 5 cells; kit 17) and the beam gun (cuts every block it crosses and bores through bodies seared, no blood, gibs; kit 18). Energy wounds are cauterized. Still to come: grenade launcher, flamethrower, ember edges and glowing gibs | live, generation 38 (36 and 37 shipped a broken page script, fixed by #89) |
| #88 | Death screen and after-fight report flattened to the bottom bar's type (`hud.js` `sheetDraw`): 11 px words, 10 px upper-case keys in their own column, 22 px rows on rules, no panel, set above the bar (no overlap). YOU DIED is a red key beside the cause; the run is keyed rows (run, points, body as before → after, weather). Open: merge repeated report lines ("A hard fall on the X: bruised.") | not yet deployed |
| #89 | Fix: merge markers left in game/client/gun.js by #86 broke the page script (generations 36, 37 did not load) | live, generation 38 |
| #90 | Modern guns, slices 3-4: grenade launcher (kit 19: bursts knock out blocks within 1.4 m, crack to 3.5 m, strike fighters near) and flamethrower (kit 20: globs spill burning oil that lingers; bodies splashed catch) | live, gen 39 |
| #91 | Modern guns: lag fix (a beam's cut made every bot and page re-map one box spanning the whole cut, 20 times a second; now only a few metres round each changed block), zappy energy-weapon fire and cell-swap sounds, a charred rim that stays round beam/bolt holes in bodies, glowing embers and burnt tunnel walls where beam and bolts hit. | live, gen 40 |
| (this PR) | Modern guns: plasma look (Ed: bright green/red/blue energy that trails and sparks): bolts drawn added as light with a white-hot head and long fading tail (charge-pistol taps green, overcharge red, beam blue), sparks shed in flight, coloured light cast as they pass, and glowing gibs from energy hits that cool white-hot to orange, red and char | not yet deployed |
| (this PR) | Blood and gore on bodies (Ed's Shellshock play): blood lands on armour worn outside the skin (plate, power armour), runs and drips there and goes with the body to its corpse (this page's own paint, not stored); another page's round that tears flesh sprays here too, and its tracer stops on your own body; corpses take rounds and blades to the end (they were left out of what a shot or swing can meet once laid down, so a body stopped taking damage once its fighter came back). | not yet deployed |
| (this PR) | Shellshock bots in modern armour: each bot draws an outfit every life, a third tactical (plate carrier and helmet, aramid), a third the response team's (counter-terrorist style, aramid), a third powered suits, the visor rig or the black power armour (`dm::BOT_OUTFITS`). Worn as real items (`outfits::wear`), so rounds meet aramid, ceramic, polymer and glass; a corpse keeps the outfit it died in. Players choose the same armours (an Armour ‹ › row under a guns kit on the class screen, ↑ ↓; Shellshock joins with `armour=`, kept per browser, not over a server restart; the range sends `outfit 1 <name>` at Start). The range's opponent, where it wore power armour (rung 7 on), draws the same way. The heavy powered suits weigh 68 to 75 kg against the black suit's 47 kg | not yet deployed |
| (this PR) | The gun range's racks hang guns: every place the ring hangs a blade, a shield, a bow or a javelin hangs, in the range, a gun, a magazine or a speedloader instead (`gun::RANGE_STOCK`, mirrored on the opponent's rack). Five guns on the first row (pistol, revolver, carbine, rifle, shotgun), long guns standing on their butts and handguns hung flat; magazines on the second and third rows; speedloaders along the gun wall. Hold E on a magazine or speedloader: it goes into the chest rig's first free pouch (refused when full). Rack guns fed by magazines (and the revolver) come loaded with no loose spares; the shotgun keeps its shells. New: the revolver's speedloader (`gun::MAGS`), six rounds at once in two rounds' time. Not built: scopes, suppressors, lights, shotgun shell carriers; the opponent still keeps off the racks | not yet deployed |
| (this PR) | Stuck in walls (Ed's report: shot or fallen into a wall, then unable to move until reset or death): a ragdoll's feet are now carried against the place (`Move.carry`), so a body thrown at a wall or under a low roof stands up a hair off it; and any body found inside the place (a fallen or rebuilt block on it, a door, a crush lift) is put each tick at the nearest free spot (`Place.free`, out in 5 cm shells to 3 m: up, then level, then down). The same search is in the Rust core (`Place::free`, place.rs), and the walker's step (walk.rs: the clone, native bots) uses it, so falls and knockdowns ported to Rust can call it | not yet deployed |
| #95 | Native bots, slice 6e: melee bots run natively inside the server too (no node helper; `CLASH_BOTS=node` puts both matches back on it). Ported from the page: live weapon contacts and their walls, clashes and gives, clicked-swing strikes and their replies, a struck body's frames held for the blow's reveal, ragdoll falls with feet kept out of walls, pain flinches and crashes, tired carries hanging lower, wind from lungs and blood, respawns made whole. A recorded 5-bot melee replays identically to the page for 794 frames (40 s), close after. Locally ~5 ms of CPU a bot frame. Shellshock keeps the corpse laid at death (#93); melee bots fall by their own ragdoll. Open: throws, guard poses, cowering, loose pieces settling (`rest`), heat and paint lines, both cores (6f) | deployed gen 47 |
| #103 | Melee hit timings: a `blows:` log line every 10 s while melee blows land (`strike`/`live`/`flail`: waited in queue, checked, judged), like the guns' `shots:` line, to line up melee stutters with the grid's slow ticks. Ed's first native-melee play (gen 47/48): very responsive, some stutter with many bots; bots steady 4-6 ms a frame, grid max tick 30-116 ms a minute | deployed gen 49 |
| #124 | The yard, worn: voxel wear paint on the yard's stone, ported from the yard viewer with Ed's picks (`wear 30 100 85 100` in yard.txt: streaks, pitting, worn edges, moss), snapped to the 20 mm voxel, plus dark worn seams on stone tops; stone patterns only, statues/hollows carved (no edges/streaks). Not ported: the viewer's tone grade | not yet merged |
| #114 | Native bots throw (6e follow-up): a bot's wind-up, let-down and throw told (`windup`/`letdown`/`throw`), the thing flown on the server's bot host end over end or point first (throw.js ported: figures, speed, drag, attitude, what leads it), against the bodies (`shot <item>` strike line) and the place (`meets`, `land`, stuck or lying). Replayed against the recorded melee match the lines have the page's form (the page's own throws come after the replay's first divergence at frame 795). Close, not exact: no held weapons met in flight, no arrow-in-the-arm weakening | deployed gen 57 |
| (this PR) | Native bots raise their guard (6e follow-up): attack.js's guard arms (guardAt, guardKeys, guardArm, shieldArm, guard, guards; GUARDS tables generated into attack_data.rs) ported to the core, and the native bots pose every guarding item on its own arm as far as the guard has risen, toward Ward's aim or their look, beside a swing that doesn't lower it. The recorded match has no bot guarding, so this is checked only for running and moving the arms, not against the page; the fists' kept and hanging arms are left out | not yet deployed |
| #98 | HUD polish (Ed's notes): the hold-E hint drawn in the bottom bar's type (no panel, HOLD E as a dim label) on the bar's lowest row, lined up with both corners; the lower-left table pinned to the bottom so its last row meets the right corner's, felt rows stacking upward | merged, deploying |
| #102 | Shellshock smoothness: the water/weather grid forgot every floor and woke every chunk whenever gunfire broke a block, its biggest server cost; now only the chunks round the changed blocks (whole above 256 at once; `GRID_WHOLE=1` = old way). Local 5-bot match: grid busy 5.6 s -> 0.8 s a minute, p95 tick 36 -> 3.4 ms. `grid:` log line every minute. Open: the bots' own frame cost, the fourth-player roster pause | merged, deploying |
| #100 | Shellshock gets its own bigger place, the yard (`game/models/yard.txt`, Ed chose 96 m: four times the hall's floor) and spawns spread out (Ed: everyone dropped in the middle, chaos, lag, instant deaths): 96 m island in a spiked moat, 4 m walkway round the edge with a broad stair each side, four solid towers (roofs 8 m, long stairs up), a high ring of bridges 8 m up tower to tower, spokes to a two-floor keep in the middle, low walls and blocks over the court; ground columns 500 mm (93k blocks, the hall 82k). The guns-only match plays there (`dm::GUNS_PLACE`, new store `{data}/shellshock-yard`), spawning only at its twenty `gun-spawn-*` (walkway and tower roofs), a spawn's danger judged over 50 m. Melee deathmatch keeps the hall | not yet merged |
| #107 | Shellshock lag guard: a long water/weather grid tick (one took 18 s after a beam hit, gen 49) held up every socket that sent a `wet`, `press`, `dig` or `stain` line, so their later blows queued behind it. Those lines no longer wait on the grid: a busy grid counts as dry floor, and snow changes are kept aside for the next tick. A `grid: slow tick` log line (over 250 ms) says which part took the time. | live, gen 51 |
| (this PR) | The beam gun is out of play until it is redone (Ed, 2026-12-17: twice in live Shellshock a bot with the beam froze the whole match): `gun::OUT_OF_PLAY` lists it, so its kit (18, lancer) is offered on no screen, drawn by no bot and refused by `kit`; the kits frame marks it `off` so indices stay. The code is kept; empty `OUT_OF_PLAY` to bring it back. Open: why a bot's beam froze the match | not yet deployed |
| #106 | The deathmatch scoreboard card (match over, and held I) restyled to the bottom bar's flat type (Ed, 2026-12-17): no dark panel, white straight on the world, dim upper-case keys, 22 px rows on faint rules; MATCH OVER (red) or the match's name as the title key with the clock beside it, the leader in gold, those who left dimmed (`Dm.boardTable`, main.js `boardCard`) | merged, deploying |
| #110 | Shellshock grid freezes (4-18 s ticks live at 14:08-14:37): a grid tick caught up on up to 10 steps at once, and with much liquid moving each step can take a second or more. A tick now stops after one step that ran past 50 ms and lets the grid fall behind the clock. Local flood test (1800 l spilt): 1 step, ~270 ms a tick, where it was up to 10. Open: a step over a big flood is still slow (pass 1 and 2 over every moving stack); the page's grid worker steps the same flood | live, gen 53 |
| #115 | Shellshock freeze between matches (5.5 s live at 15:39, the database held by the arena reset): the reset wrote the duel's two bodies' voxels fresh, then the match took them away again in the same transaction, fold3's overlay making each removal slower. The match's reset no longer fills them (their rows kept so their seeded items go), and the bodies are taken away one a transaction after it. Local, one core: reset ~10 s + 1.7 s -> ~0.4 s + 1.4 s. `dm: a new match begins (… ms)` now times each part. Open: the first reset after a restart still rewrites every changed item's voxels (~9 s locally) | live, gen 58 |
| #117 | Rain no longer fills the hollows with puddles (Ed, 2026-12-17: not interested in rain filling physical voids; the rest of the rain stays: fires put out, sight, sound masking, wet cloth, washing blood). `rain.hollow_l_min` default 3000 -> 0. Live, a rainy Shellshock round kept the water grid climbing to 30+ ms a tick (38% busy) and shots queued; local full rain now 0.8 ms p50 | merged, deploying |
| #121 | Shellshock yard: the colonnade vaulted (an arch between every two piers under the walkway, a rib from each pier to the wall, 40 mm steps) and iron work (railings with finials along both sides of the high ring and the spokes, open where the spokes meet the ring; six chains under the ring, three ending in gibbet cages with skulls; four rusted grilles across niches in the wall under the walkway), from Ed's viewer "The yard, worn". In its own `game/models/yard-vaults.txt`, read after `yard.txt`; ~9.5k blocks, +57k faces, 156 KB text (repeated steps as `grid` lines). Uses yard-columns.txt's materials | not yet merged |
| (this PR) | Shellshock yard: no holes round what stands in the ground (the "haunting" viewer work, Ed 2026-12-17). A `cut` part takes out every whole 500 mm ground cell whose centre it covers, so the 600 mm piers, the thin cover walls and the court stairs had gaps beside them down to the ground's bottom (6 m). `tools/yard-collars.py` fills the rest of each taken cell back with `collar` boxes (20 mm-snapped, cut 0, 614 of them, one block each); rerun it after adding or moving a cut part. | not yet merged |
| (this PR) | The yard, worn: stair treads and stone tops carved on the 20 mm voxel (Ed's "Old temple" settings from the "The yard, worn" viewer: stairs 97, broken tops 37), made lean for the game. `game/client/tools/yard-wear.mjs` rewrites `yard.txt` in place (originals kept as `# worn:` lines; rerun it after changing the yard's stairs or concrete boxes, `--check` says when it is stale): each stair a box per tread with its nosing rounded, a worn dip in the walking lane(s) and chipped corners; each concrete box's top 320 mm a coping whose lip is sunk, worn round at the corners and chipped. +11.0k blocks (108k -> 119k with the columns), +63k faces, nav nodes unchanged (-1%), every stair still climbed by the bots (flights under 1.2 m left whole, under 2 m without the dip). Also owns the yard port's block budget (project memory yard-budget.md) | not yet merged |
| #122 | The yard's keep raised (Ed, 2026-12-17, from "The yard, worn" viewer): three more storeys of old stone at 12, 16 and 20 m (12, 9, 6 m square) with inner stairs, arched windows, broken parapets and fallen stones, topped by a hollow spire sheared on a slant to 23.8 m, its north-east half fallen; the north-east tower's stair half collapsed into a heap. Bots can walk from the court to the spire (nav checked). +~1.1k blocks (93k -> 94k). No new spawns up there. Ladders (climbable) follow in a second PR | merged (deploying with the next yard deploy) |
| #119 | Statues in the Shellshock yard (Ed, from the "yard, worn" viewer): stone copies of the fighters' own bodies, posed and worn, limbs lost: two broken fountains with saints, 24 saints in niches along the colonnade, four life-size figures on the terrace (20 mm, the fighters' own voxel, so they can be taken for players), two orcs sinking into the court, two toppled orcs with their heads beside them, two great heads half sunk. Their own file, `game/models/yard-statues.txt`, written by `tools/yard-statues.py` (rerun it to change them); +8.9k blocks (yard 125.2k to 134.1k), +52k faces, nav nodes -0.2%. | merged, deploying |
| (this PR) | Climbable ladders (Ed chose 2026-12-17): a `climb <name> x0 y0 z0 x1 y1 z1` plan line (not a block); Move climbs while in one (W up, S or W looking down descends, side keys edge along, jump lets go, over the top the lean carries you onto the ledge), the server counts a body on a ladder as on something (no fall damage climbing down). The yard gets five: iron rungs up the SW and NE towers' court faces to their roofs, timber ones onto a low wall, from the keep's roof to its first terrace, and up the NE tower's broken stair; their rungs are `soft` materials (ladder-iron, ladder-timber). Bots don't climb yet; the sunk garden's ladder waits for the garden | not yet merged |
| (this PR) | Dropped gear lies where it fell (Ed, 2026-12-17: in both deathmatches the guns, armour and items of killed fighters piled up in one spot). Cause: an item a fighter lets go (a death's drop, armour knocked loose or shed) reaches the pages with no place, and each page put another fighter's at the clone's hand or the clone's place; in a match the clone is no one, standing at one fixed spot. Now it starts from that fighter's own hand, or falls at its own place (where it was last seen if its record has gone); a corpse's pouch rolls are laid beside it by the server as its other gear is | not yet merged |
| (this PR) | Gunshot hits that show (Ed's Shellshock play, 2026-12-17: kills sometimes took longer than expected and hits did not signal themselves): a round that meets worn armour now shows it at once on every page, the shooter's, the one shot and everyone watching: a burst of sparks and fast streaks off the face, a short flash that lights it at night, black ceramic chips (and gold backing) where power armour shatters, and on pages other than the shooter's the armour's clank (main.js `roundOnArmour`, `ghostOnArmour`). Before, only your own rounds on fresh ceramic gave a few chips; bots' and other players' rounds on armour showed nothing. Blood from a round is about twice as much, with a fine mist at entry and exit (`roundBlood`, `GUN_DROPS` 3000); the wounds' bleeding (server) is unchanged. Open: a hit marker that tells armour from flesh | not yet merged |
| (this PR) | Shellshock: guns and ammo strewn about the yard (Ed, 2026-12-17: "more ammo strewn about the level, weapons randomly placed when a new round starts"). Every round (and a match that goes on with none) lays 10 loaded guns (in-play ones, shuffled, never the beam) and 28 ammo boxes at spots drawn afresh: half on the court, a third on the walkway and keep floor, the rest on tower roofs, bridges and the keep roof, 3 m apart (`strew.rs`). An ammo box (olive can, pale band, the page's own model) taken with hold E makes the held gun's spares whole (`gun::top_up`; refused with no gun, a battery gun or full spares). Magazines lying on the floor can now be taken too. The reset also sweeps kit items whose holder went (dropped kit guns and their rounds piled up in the store every round). Open: bots don't pick anything up; counts are guesses for Ed to tune | not yet merged |
| #130 | Dwarf Fortress gaps (Ed, 2026-12-17, from the DF homage assessment): each organ its own material (heart nearly muscle; lungs easy to pierce but cushioning a blunt blow; stomach a muscular sack; intestine tough, rolling loops; liver and spleen friable, split by a blunt blow; brain and the plain gut cells as before), a stale store's shared organ rows replaced on start, no format bump; and a clicked blow on a body down on the floor (lying, limp, crawling, rolling, rising, or out cold) × `down.struck_pm` (1300): the floor backs it. Not the stomp; the single player's own posture is not seen server-side (only when out cold). Open: tendons, ligaments, sensory nerves; grappling | gen 64 |
| (this PR) | Expressive gibs (Ed, 2026-12-17: lean into exaggerated gore for truly destructive wounds): the hanging spilled gut is ~40 cm of segmented loops with a torn red lip, wet highlights, purple liver and spleen, and swings as it hangs; a fresh spill throws a gush of gut loops, red and purple offal and blood; any blow or round that tears organ voxels from the core throws chunks of them (debris shades 18 gut, 19 heart/lung, 20 liver/spleen, 21 brain, 22 scrap; big, heavy, lie ~30 s). Every cut-off face of 6+ voxels (a limb off, a body cut in two, on both the stump and the piece) hangs strands of torn muscle and tendon; a face across the torso or hips hangs gut too; a head that has lost 4+ brain voxels hangs brain from its newest wound. Gibs lying on the ground pop under a footstep into scraps and a blood splat. Server: any blow that removes the intestines spills them (blunt tears too) and `spill.voxels` 6 -> 3, so a round through the gut spills it | not yet merged |
| (this PR) | The Tower in ebbing fog (Ed, 2026-12-18): the tower's page opens at 10:00 in his thick fog (fog run, 770 ‰, a 70 % wind toward 155° gusting 75 %) and its hours run, a day in 24 minutes. The fog holds at that baseline by day and is let up through the night (to about 70 % of it by full dark) and in slow clearings that come and go over tens of minutes (`Tower.fogAt`, knobs in `Tower.FOG`); the page sends `fog` lines as it moves. The fog slider sets a new baseline; `duelTowerFog.on = false` holds it | not yet merged |
| #129 | Grappling, slice 1 (DF-homage gap 1, Ed 2026-12-17): E + a hand's button with that hand empty takes hold of the part of a living body under the aim (in reach, about 1 m; overhead the hovered part). The server keeps the hold (`grabs` table, `grapple.rs`; a hold stands while the holder is awake, its hand grasps and is empty, and the body held is alive with that part on it). The holder drags the body held (kept within 0.85 m), the holding arm reaches for the part, the HUD names what you hold. E + that button again lets go. Held, a dash or a jump pulls against the hold (muscle against muscle, 30% a pull at equal muscle, halved against two hands). Format 100. Next: wrench a joint, choke, strip a weapon, throw down; then the clone and bots grapple | gen 63 |
| #131 | Grappling, slice 2: the hold worked. A hand that holds a body does not punch: its click works the hold, X + click throws. On a neck the click squeezes it shut (the body cannot breathe: faints, then dies Strangled, the kill the strangler's; a second click or letting go eases it, and a squeeze whose hold fails lets the neck breathe). On a hand that carries something, a roll strips it to the floor (35% at equal muscle). On a limb, each click wrenches the joint (26% of the way at equal muscle, with pain) and at 100% puts it out of joint (`breaks::JAMMED`: the segment stops and is shown "out of joint"/"dislocated"). X + click throws the body held down along your look (45% at equal muscle; the hold ends either way). Harm cause `grapple`, death how `strangled` | gen 64 |
| #127 | Crippling (Ed, 2026-12-17, from the DF-homage review): hold K in a match (melee or Shellshock) to give in, in any state but dead. A loaded gun fires into the head through the mouth (inside any helmet; up to 3 rounds for seared bolts), a blade is drawn across the throat, an axe or mace comes down on the crown; with nothing to turn (no grasping hand, empty gun) the body lets go and bleeds out where it lies. The kill goes to whoever last hurt it ("X gave in to Y"). Bots seek out the vulnerable: a body down, crawling or dragging itself counts 0.4 of its distance when a bot picks its foe, and native bots aim at where a downed foe lies (they aimed at a standing chest over it, as their view had no `centre` for a puppet). Desperate fire: lying down or crawling, a gun still fires (it could not before); with a leg or hand gone a two-handed gun (hand cannon, grenade launcher, flamethrower) fires in one hand (server: `gun::crippled`); lying, legless or one-handing a two-hander, every round goes wild (cone x3 + 60 mrad, kick x2). Felt wounds (the player's): a leg with a wound in it this life limps as an arrow-lamed leg does (walk only, 60%; both legs half that); a gun held in a wounded arm wanders (12 mrad an arm, the gun hand's twice); a reload takes 40% longer for each wounded arm. Bots do not feel these yet. Also a `dm: anatomy` log line per death and the `cripple_survey` test | gen 64 |
| #133 | The meadow (`/?meadow=1`, M on the title): an 80 m open field with a pond, rocks, dead trees and a rack by the gate, its own arenas (`{data}/arenas-meadow`), no bouts. Body 2 there is a dog (new kind 5, `game/src/dog.rs`): sculpted on a man's 16 parts held in a four-legged stance (root tipped face down, limbs turned under), so every wound, cut, bleed and death rule is the same; ~8,300 voxels, wolfhound-sized. It stands still (no mind yet). The ` menu can pin it on any body. Next: gait and mind (slice 2), bite (3), latch on grappling's `grabs` (4). Design: https://claude.ai/artifact/Yb8YpUmxWFBh5UddCqhLPu | gen 64 |
| #135 | Lightning and thunder in the rain (Ed, 2026-12-17): from 150 per mille of rain, strikes worked out on each page from the shared clock and the rain (`storm.js`), so every page sees the same flash and hears the same thunder; no server lines or work. Light rain: a far strike every couple of minutes; the heaviest: about every 11 s, median ~1.3 km. A flash is 1-4 strokes lighting the ambient, sky and air (key light and shadows untouched); strikes within 6 km draw a forked bolt in the sky (a far-plane pass after the air, else the rain's air hides it). Thunder after distance / 343 m/s: near, a crack and crackle then a roll; far, a low roll; duller under a roof, panned toward the strike (`Sound.thunder`). `duelStorm(t)` holds the storm's clock for checks | not yet merged |
| #136 | (beasts, slice 1b) Ed's first play, 2026-12-17: the dog kept standing on stumps after both front legs came off. Now a beast held in its stance falls limp (a ragdoll from where it stood) once fewer than three legs work (front legs = arm slots, hind = leg + foot; a lost part is limp) or its torso or hips go limp; knocked out or dead it was limp already. Client only (`beastFalls`, main.js). | not yet merged |
| #143 | (beasts, slice 2) The dog walks and has a mind (page-side, `dogMind` in main.js): friendly until hurt. It wanders near where it started, trots up when you come within 14 m and stands a little off you; hurt (a blow lands), it runs from you for 20 s and shies from your hand. Hold E by its head to pet it: it stays by you, its hind end wagging, for 6 s. On three legs it hobbles at 40% pace. A trot gait (`Creature.hold`'s `trot`): diagonal pairs swing with its stride, a paw coming forward lifted. Still known: seam voxels (red at the shoulders and hips, a yellow nerve line above the neck) from the rest-grid bridges. Next: bite (3), latch on grappling's `grabs` (4). | not yet merged |
| #151 | Gunshot knockback tamed (2026-12-17: a slug shot slid a prone body half the arena "like ice"). A gun's round now pushes a body only by its true momentum, what it left in the body over the body's mass (`strike::SHOT_PUSH_PM`, 1000). It had pushed with its damage force (the speed factor `force.fast_mm_s`, 9× for a pistol, 12× for the slug, ~22× for a rifle) × the swing share `push.blow_pm` (6×): a pistol round at point blank shoved 2.5 m/s, a slug ~12 m/s. Now a round passing through barely moves a body and a stopped slug ~0.15 m/s, so rounds never knock a body down by push (wounds still drop it). Arrows, throws and melee unchanged. | not yet merged |
| #148 | (beasts, slice 3) The bite. A hurt dog on four legs turns on you: it runs in, lunges at you and bites (the page's `dogBite`, one each 1.1 s while angry, 20 s from the last blow on it; a lame dog still runs). The server judges a bite as the jaw's own blow (`game/src/bite.rs`, the stomp's way): teeth = a hard blunt zone with 6 points (`TEETH` light 240 / heavy 400 momentum × what is left of its head × the new knob `bite.force_pm`); only a kind with a jaw (the dog), alive, awake, its head on. Local check: 19 of 20 bites landed on the legs (at the first tuning, 150), cutting skin and bruising. Next: latch on grappling's `grabs` (4). | gen 72 |
| #160 | (beasts, slice 4) The latch. An angry dog's bite seats its teeth about half the time (`DOG.latchPm`): the page sends `latch dog you part` and the server holds you on grappling's `grabs` row (dog, HEAD) (`bite::latch`, same checks as a bite). While latched it shakes every 0.65 s (teeth swept across the held part, each pass judged as a bite) and lets go after 4.5 s, when lame, or when struck hard (`unlatch`). Its lower jaw is its own bone now (`Rig.jawSkin/jawTurn`, the last break bone): it gapes in the lunge, clamps around the held part, quivers on a shake, pants at a run. Struggle (dash/jump) breaks it by muscle odds like any hold. Next: a pack + boar/deer (5). | gen 79 |
| #163 | (beasts, slice 5) A pack, the dead eaten, deer to hunt. The meadow keeps four dogs (bodies 2-5, the extra fighters' ids, `meadow::ready`/`beast`) and a deer (body 6, `creature::DEER`, sculpted the dog's way on its stance: `dog::fill_of`, slighter, thin-legged, antlered, no bite); the page asks for a new one when one is gone (`fighter`, each 45 s). One dog hurt riles every packmate within 18 m. Carnivores eat the dead (page `foodFor`/`dogGnaw`: you dead, a dead deer, a corpse of another kind, within 30 m): head down (`Creature.hold`'s `feed`), a gnaw each 1.3 s (teeth driven down through the part and dragged, judged as a bite), until under 30% of the body is left; you living within 4 m are growled at, within 2 m bitten. Hunger (0..1, full to starving in 150 s, each gnaw feeds 5%) sends a dog past 0.6 hunting the nearest deer within 40 m; a packmate hunting draws the rest (`preyFor`; the dog's own mind and bite run with the deer as its foe, `asPrey`). The deer grazes and flees you (10 m, 30 m once hurt) and dogs (12 m, 28 m when hunted). Nourishment as a stat (growth from eating) is a later system. | not yet merged |
| #153 | Prone and rising, slice 1 (Ed, 2026-12-17: getting up was one floaty swing, crawls hovered): a change of posture goes through the poses a body really takes, its supports put down by IK (motion.js `pathOf`/`along`, mirrored line for line in crates/bots posture.rs, checked equal). Face down: push-up on planted hands, hands and knees, one knee up, standing. On the back: sit-up on the hands behind, onto a knee, up. On a side: over onto the front first. Legs giving way: knees hit, hands catch, down on the chest. The body is pressed to the floor every frame of a change; planted hands stay put. Face-down lying is flat (chest, hips, thighs down; was propped on face and toes); a crawl let go stays face down. Minds aim no lower than 0.17 m (0.11 m stabbing) at a lying body (crates/core blade.rs). Next: slice 2. | merged 9757466; live gen 75 |
| #154 | Prone and rising, slice 2: the crawl itself. Face down the head is up and the legs push in turn with their own side's hand, swept out along the floor, toes dug in (a frog leg's bent knee lifts the foot high: the hip turns only 30 degrees); the hips stay on the floor. Down on the back it now scoots feet first on the back (heels reach out ahead and pull, hands at the sides) instead of flipping over to crawl; a crawl let go keeps the side it was on. A body down on a slope or step tips with it and rests on that plane (main.js `slopeUnder` from Place.groundAt; motion.js `onSlope`/`lowestOn`; native bots the same, checked equal on 12 paths). | merged e0aa916; live gen 75 |
| #155 | Army crawl (Ed, 2026-12-18: the crawl read as a crab crawl, elbows up): face down the forearms lie flat on the floor ahead, elbows down and out, forearms in toward the head, and pull in turn (motion.js `forearmTo`, Rust `forearm_to`); legs draw the knee up and out along the floor, inside of the leg down. A forearm whose hand is gone rests flat; with no working hands the legs push in turn. Native bots equal on 15 paths. | merged af761a7; live gen 76 |
| #137 | Grappling hint (Ed, 2026-12-17: show when a grab is possible): with a hand empty and a living body's part in reach under the aim, the E hint reads "E + left click: grab the clone's left forearm" (the buttons of every free hand), looked for 10 times a second | gen 66 |
| #140 | Grappling, slice 3: the clone and the bots grapple (Grapple.mind in grapple.js, mirrored for the native bots in crates/bots/src/page/grapple.rs). At most one move every 0.7 s: held, it pulls against the hold (half the turns); holding, it squeezes a neck shut and keeps it so, strips an armed hand, wrenches a limb, now and then throws a standing foe down (30%), and lets go of a downed foe's limb to go for the neck; otherwise, within 0.95 m of a living foe with a hand empty and no swing, it takes hold (30% a turn with both hands empty, 8% with one): a downed foe's neck, a standing one's weapon hand, else its neck or a limb. Your hint says when you are held ("the clone has your neck · dash or jump: pull free"). Checked headless: the clone held by the player struggles; the clone taking hold of you is not seen headless | gen 68 |
| #139 | Votive candles and a brighter moon in the Shellshock yard (Ed, 2026-12-17: the yard at night too dark). 16 banks of wax candles (137 candles, 239 soft blocks, nav unchanged) in the keep (ground floor corners, the 4 m floor, each raised storey, an altar bank on the third) and the sunk garden (tree roots, pool, saint, a corner): `game/models/yard-candles.txt`, written by `tools/yard-candles.mjs`. Each bank one light (`candle-*` anchor, FireLight's "candle": warm, 7 m reach, lit day and night) and each candle its own drawn flame (`wick-*`). `sight.moon_pm` is now the moon's brightness for what is drawn as well as what is seen (Sky.at's `moon`: its light, and by night the ambient and the sky's colours); default 1000 → 2000, max 6000, tunable live. Seen: the page and the server already build the yard to different digests on main (same block count), not from this change; unexplained | not yet merged |
| #144 | The Tower greybox (`/?tower=1`, T on the title; Ed, 2026-12-17): the Broken tower walkable to floor 40 (96 m floors, 3.84 km) with stairs, spiral, arcades, trunk and tear blocked out; the ~880 m town and city wall at its foot; the Sea to Sierra land drawn to 240 km; the volumetric cloud deck over floors 21–40; a readout of height, cold, wind and air. No combat. L flies, PageUp/PageDown a floor. Poses may be 5 km out (was 100 m). | generation 70 |
| #146 | Crippling, round 2 (Ed, 2026-12-17): holding K in a match now shows the gun turning toward your face over the hold. Bots feel their wounds (native): a wounded leg limps, a gun in a wounded arm wanders, and lying, legless or one-handing a two-hander they fire wild as the player does; a bot that lies grounded, handless or with both arms hurt and bleeding for 6 s gives in half the time. Hand grenades (`frag`, `game/src/grenade.rs`): every Shellshock fighter spawns with 2 on the belt's front (belt slots 5-6). Hold 4 to pull the pin (it is in the hand, slot 7), let go to throw it (it flies as the launcher's grenade and bursts where it lands); down or crawling it is dropped where you lie; held or left 4 s it cooks off where it is. A blow near a worn grenade, a round passing within 45 mm of one (over armour too) or a hit on the hand holding one primed sets it off (chains to the other one on the belt). A frag burst is the launcher's blast plus 3000 fragments flung every way at 600 m/s, each a pellet strike on the body it meets as last posed (at most 12 a body, 30 within 1.5 m); walls and floors stop them, so it fills a room and not the next one; lying flat 5 m off takes about 1 where standing takes about 5. Every page sees a body's or a hand's burst (`dm-boom`). Not yet: bots do not throw grenades; a thrown one bursts on impact (no fuse while it flies, no bounce) | gen 71 |
| #147 | Falls that kill (Ed, 2026-12-17, from walking off the tower): a fall the server saw is no longer held to the heights within 6 m of its landing (off the tower it counted as nothing); from `fall.lethal_mm` (15 m, five storeys) the blow lands again head first (dead), from `fall.burst_mm` (40 m) on front and back too (gibs). Every mode. | gen 71 |
| #152 | Terminal velocity and the deadly-fall scream (Ed, 2026-12-17): falls ease to 55 m/s (`Move.C.TERMINAL`; no drag under 20 m/s), the landing's blow no faster (`fall.terminal_mm_s`); past `fall.lethal_mm` of drop the player's arms windmill, legs kick and it screams (`Fall.dread`, `Fall.flail`). Blade positions may be 5 km out like poses. | not yet |
| #157 | Quick-switch with 1-9 (Ed, 2026-12-18: "I don't recall ever mapping these"; the hold-4 grenade came in with #146 unasked). Every weapon on the body (hands, sheath, back, hip, back strap, pouch weapons) and the grenades on the vest get a number the moment they come onto you, the lowest free one, kept while they stay on you; the lower right corner shows it in its first column (gold when in hand). A number brings that thing to the hand: what the hand held is stowed first (the server's stow: the sheath, else the first free place it fits), then it is drawn (`slots.js`, `slotPress` in main.js; the lines the doll's drags send). The grenades' number readies one in the hand (what it held is put away): hold a click to pull the pin, let go to throw; it stays readied while grenades are left, another number puts it back. 4 no longer primes. Not yet: the readied grenade shows in the hand on your own page only (others see it once the pin is out); weapons in the pack get no number | not yet deployed |
| #161 | Blasted stone looks solid (Ed, 2026-12-18: grenades left paper-thin floors over a void). A burst digs a bowl (`blast::in_bowl`: 1.4 m round, 0.6 m deep under it) instead of a 1.4 m sphere: the ground and what stands in it sink to the bowl's floor (`matter::sink`, a drop on a block that never falls; the page draws ground sides by the tops as they are now), other blocks in the bowl are knocked out. Its reach past the bowl cracks only (never past the material's most, never knocking out; iron not at all), so two bursts no longer erase everything within 3.5 m. The yard's walkways, ring, spokes and keep floor/roof are 1 m of layered stone (`tools/yard-beds.py`: 750 mm flags over two bed courses; capitals, arches and chains moved down 700 mm), so one grenade craters them and two break through; blocks longer than 3 m (the worn lips, up to 96 m) are cut to 3 m. The gibbet cages are strapped to their chains (they hung unattached, holding the chains up) and fall with them. Yard 145k to 160k blocks, 559k to 595k faces, bots' map 54.5k to 53.2k nodes. | gen 80 |
| (carry) | Cries carry by distance, walls and weather (Ed, 2026-12-18: far, injured opponents' screams were really loud). A voice now falls off further than a gunshot (sound.js `CARRY`, `carry`), loses its top with distance (a far scream is a thin wail), is dulled and ~11 dB quieter when a wall stands in the straight line to the ear (SoundEvents.pathOf, a Place ray; half that over a low wall), keeps up and echoes more inside the ring or a room, and is masked by rain, wind and falling or lying snow, more the further it comes. A body bled weak (850 to 400 pm left) screams thinner, quieter and shorter (`SCREAM.weak`). Only voices; shots, blows and steps unchanged. | not yet merged |
| (spatter) | Wall spatter (Ed, 2026-12-18: a close slug-gun kill left the wall behind clean; he expected blood and gibs blown back onto it). A heavy round met close now blows out the far side whether it exits or not (main.js `blowback`, `blowPower`: energy over `BLOW.full_j` 3 kJ, full within 2.5 m, none past 9 m; pellets and pistols a little, slugs and rifles fully): a fast tight sheet of blood, a slower fan, flung scraps and lumps; exit drops skip their own body for 60 ms so they fly on instead of landing on the corpse (`Blood.spray` `from`). Gibs now stop on walls and block tops (`Gun.debrisStep` `wall`, main.js `gibWall`), splatting blood where they strike. Gut lumps lay 4.5 s by a slip in `DEBRIS_S`; now 30 s as meant. Client only; not yet merged. |
| #164 | The root city in the Tower level (Ed, 2026-12-18: "flesh out the tower level environment itself with the town hub"). The greybox town is replaced by the root-city diorama (late-empire canal city, design thread "Design the root city's look"), converted box for box: the walkable Canal Quarter (Hall Square, Lantern Quay, bridge, Arcades, market lane under the aqueduct), the gate passage, Tower Road with its colossi, the podium stair and the bronze portal with a walkable wicket door; the rest of the city in rings round the 8-sided moat as cheap backdrop to a 960 m square edge wall. Inside: Ed's locked open first span (plinth to 40 m, 12-bay frame, overhanging planted decks at 100/196/292, the spiral quarter of tower houses), the drum from 388 m up as before. A stair tower by the gate court climbs to deck 2 for now (the diorama's roof-to-roof stairs are not walkable yet); floors 2–4 have no set route yet. Start: Hall Square. `tools/root-city/vendor.py` copies city.js from project files with game-mode guards, `node tools/tower-city.mjs` writes `game/models/tower-city.txt`; four new shader patterns (megalith, brick, tile, bands). 135k blocks, 700k faces (yard 558k), 6.1 MB plan text (1.0 MB gz), build+mesh ~1.8 s on the node probe; the page takes longer to load than the greybox. | merged 98b1328; live gen 82 |
| #165 | The hub lit at night and walked into (Ed, 2026-12-18: "start with the lighting and making the player hub more detailed, actual interiors properly scaled"). Every service has a real ground floor to walk into, its doors and open stall counters left open: the inn (taproom, hearth, tables, casks, stair), the smithy (forge and hood, anvil, quench, racks), the Hall (colonnades, dais, the grilled stair to the vaults), and three new rooms, the buyer (counter with brass scales, shelves, sacks, chests) and the outfitter (racks of coats, bolts of cloth, boots), both moved to face Hall Square, and the healer (cots, remedies, herbs hung from the beams). The city's ~150 lanterns, sconces and lamp posts light at dusk (FireLight `lamp-*`, the 36 nearest the eye), hearths, the forge and indoor lamps burn day and night (`candle-*`), and two windows in five glow from within at night (new `glow` pattern, `uGlow` = the lamps' share). `keeper-*` anchors mark where shopkeepers will stand. tools/root-city/game-hub.js (spliced by vendor.py). 135k blocks, 493k faces. | merged 38b4239; live gen 87 |
| #177 | Townsfolk and a grand Tower at night (Ed, 2026-12-18: "passive npcs walking around on loops, or staffing stores, or browsing"; lights "visible from much further away"; the Tower "a lot more brilliantly lit at the base... a crown jewel", murk kept for the floors above). Page-local townsfolk (town.js): six shopkeepers, seven browsers, eight walkers on the square, the quay and the road. Lamps behind the eye are dropped from the 32 light pools, lamps reach 140 m, and the last few fade in so none pops on. Tower page only: bright flame light rolls off (no flat yellow walls). New `brazier-*` lights (wide, day and night): fire bowls up Tower Road and at the stair, beacons in the gate towers, fire baskets on the gate and the portal jambs, lamps along the lintel, fire bowls and stands in the gate court. Above floor 1, lamps burn as candles. `?folk=N` caps the townsfolk. | merged 505aa11; live gen 91 |
| #181 | Lamps seen across the whole hub (Ed, 2026-12-18: "visible for about as large an area as the main hub... from the vault to the canalside arch-gate"). Past 14 m from the eye, lamps are gathered into 14 m cells (28 m past 40 m), one light per cell as strong as its lamps, with no shadow and no flame drawn; indoor candles past 24 m are left out. The 32 light pools now reach about 110 m. | merged 410aeef; live gen 93 |
| #208 | The meadow far out in the Tower's country, and the city's round wall with gates (Ed, 2026-12-20). The meadow page draws the country round it (vista.js at-mode, MEADOW_AT north-east, 6.5 km): a high down over rolling hills and a patchwork of fields and hedges, a winding dirt road to the North Gate with trees, farmsteads and spindly windmills, the Tower and its town on the skyline through the clouds; by night the town's, Tower's and farms' lights as points; the far land takes the weather where you stand (snow, wet, murk). tower-plan.py: the square edge wall replaced by a round wall at 478-484 m with towers, four great gates (North at the end of the street north of Hall Square, East, South, Sea) and four posterns, the corners outside grassed. Walk out of the North Gate up the road and you come to the meadow; walk off the meadow down its road and you come back in at the gate (main.js roadFrame, `&at=north-gate`), two watchmen at the gate (talk.js). Not yet: arriving at the meadow as your own body (it opens the chooser), the far road thin at eye level, the street from Hall Square to the gate fleshed out, black night clouds. | merged; deploying |
| #209 | The Pit was empty (Ed, 2026-12-20: walked to the sunken quarter, the ring had no opponent and no weapons on racks). The opponent's saved stance came before the tower's place, so the page put it at the bare room's home [0, 0, 4], the Tower's foot 270 m away, and sent that back; now once the tower loads (and on every stance frame) a living opponent not at the Pit or the Shooting Gallery is put on the `clone` mark at the Pit (main.js pitHome). The Pit gains racks on the square's inner walls as `shop-<place>` anchors (tools/tower-pit.py): the clone's first row (9..17) on its north wall, the second and third rows' copies (27..35, 53..57) on your south wall; Rack.stand follows a shop peg's facing, and a spear on a peg stands on the floor under it. | merged; deploying |
| (Pit ladder) | The Pit's ladder, its funnel, and a way through the Tower (Ed, 2026-12-20: "implement the entire 'game loop' of the original arena"; "only one way into the player's side"; "another large Gate opposite of the current/primary gate ... beeline over to the pit"). The ring's ladder now runs in the tower's Pit: place::has_ladder/ladder_middle_mm/ladder_spawn measure its rules from `pit-middle` (a spawn away from the Pit, the Shooting Gallery's, is as before); the page's inRing is true while the opponent is at the Pit, its square checks offset by ringMid, a new opponent walks from its half through its gate (walkInGoal: no Nav in the tower) and stands on its half's floor, not the roof. tools/tower-pit.py: portcullis mechs gate-s/gate-n, the bell, the terminal, opponent-half; the outer north gate walled up and the opponent's half roofed over (one way in: the south gate into your half); racks moved to your half's outer wall. Feet keeps no rack span when racks are shop pegs (they held the opponent to the old room's walls). tools/tower-city.mjs: the South Gate (open monoliths, a walled and roofed passage), an avenue through floor 1 (x +-7.5, piers, from the well south), a stair down the podium, a road, a bridge over the moat and a street through the south quarter to the Pit's north rim, fire bowls. | not yet merged |
| #207 | Nerve: a psyche that violence wears down, and that the town reads on your face (Ed, 2026-12-19/20; design doc "Nerve: a psyche that violence wears down"). First simple cut, all on the page (nerve.js, kept in localStorage `duel.nerve`): deaths and spilled guts/brains you actually see (eye cone + place ray, nearer worse) and kills you make (closer worse, a pleading one worse still) shock you; a share sinks into wear that falls in quiet, faster in the town; the same kind of horror hardens you and softens again in quiet. Shaken and rattled show as a drained, darkening screen, the heartbeat and muffle, and shaking hands. A ledger (seen, kills, pleading kills, spared) makes traits: hollow, cruel, hungry (both), ruthless, kind. Townsfolk and keepers remark on your bearing when spoken to (Talk REMARKS); the cruel and hungry are shunned by passers-by, the inn and healer; some choices need a bearing (the inn and healer calm the shaken, the healer lets the kind help, Vesk offers the cruel the lane). Not yet: server-side nerve, breaks (flee/freeze/fury), the Hunger's craving, HUD mark, bot dread. Check hooks: duelNerve(), duelNerveSee(), duelNerveLedger({...}), duelNerveReset(). | in review |
| #206 | Severed parts as loot (Ed, 2026-12-19, picked "severed parts and whole organs": a fetch quest may want "an intact head"). Hold E on a cut-off part of 40+ voxels (gear::REMAINS_MIN_VOXELS) carries it as an item named for what it holds most (head, torso, left arm, right hand...; gear::remains_name), into a slot or the pack. The piece itself is kept, parked at gear::PARKED_Y below the world (its voxels, wounds and `origin`, the body it was cut from; never evicted, page rests refused), and the item's `home` names it (-2 - piece). Set down (put, a swap's give-up, a death's drop) it is the same piece again, at the body's stance, or where the player was last seen (gear::place_unparked). Page: lootItems/TAB feet offer severed parts; pieces.js gives way to the server's place when one is parked or set down; GEAR_G weighs them (head 5 kg, leg 11 kg, torso 30 kg). Spilled organs are page-only gibs, so not yet takeable. | not yet merged |
| #202 | Pick up anything lying on the ground (Ed, 2026-12-19: "I can finally pick up anything that happens to rest on the ground": bandages and grenades dropped in deathmatch, knocked-off armour, story things in the Tower). Dead fighters' gear already lay as real items, but the page offered only weapons, magazines and ammo boxes (the bandage pickup was dead code). Now hold E offers every lying thing (main.js lootItems/lootFrame): a pack or quiver is put on, anything else is `stash`ed, which the server sends where it belongs first (gear::belt_slot_for: a roll to a belt pouch, a grenade to its loops, a magazine to the rig), else to the carried slots, else the pack; a grenade with its pin out is refused. TAB's "At your feet" lists every lying thing within reach, draggable to belt, slots, pack or hands. Wearing a carried armour piece still means dropping it at your feet first. | merged 232ea21; live gen 108 |
| #198 | A real inventory (Ed, 2026-12-19: "a space for true freeform inventory... without a pack... maybe 8 slots. adding a pack should double or triple the space... when I pick up the package... it should end up in the inventory... packs should probably be able to be sold in the outfitter... larger packs... easier to get overburdened if your strength isn't high enough"). Server: every fighter has 8 carried slots (`Place::Pocket`, format 102; `pocket`/`unpocket`/`stash` lines, gear.rs); packs hold by slot, not voxels: the pack 8 more, the new rucksack 16. `stash` takes a thing lying straight into the first free slot (else the pack), no hand. The errand's parcel is a real item laid by the healer's door in the Tower (gear::PARCEL_ID); hold E stashes it; handing it over in talk (`deliver`) sends it back to its door. The outfitter sells both packs in talk (`buy`, naive: worn if none, else at your feet). TAB: an Inventory grid (your 8, then the pack's slots, dashed) with a count and your load; drag in from hands, feet or anywhere through a free hand. Weight: carried things count; past 14 kg x muscle (CARRY_G) the rest weighs in whole ("overburdened"). Old stores are moved aside on start (format bump). | merged 1d5865f; live gen 107 |
| #197 | Bots' and other players' bullets mark walls too (Ed, 2026-12-19: "only I seem to produce bullet hole effects... bots spraying bullets everywhere don't produce any effects"). Every page flew another page's round as a tracer to carve and chip the wall it met (ghostBites), but dropped it the moment the server's ammo frame said its own page had landed it, which for a native bot is ~one 50 ms frame, long before the tracer got there. Gun.applyAmmo and bowFloor now leave those tracers (not thrown grenades) to fly on and end themselves where they meet something. Each is also heard where it meets the wall (thud, or a ricochet's whine), as the shooter's page hears it. Local Shellshock: 106 of 108 bot rounds carved a wall on the watching page, before only 2 of ~190. Page only. | merged |
| #195 | TAB, the body and what you carry, made plainer (Ed, 2026-12-18: "match the overall typographic approach of the game... nothing drags under my cursor... an inventory grid roughly shaped to the size of the body... full color"). doll.js's screen redrawn in the bar's type (11 px mono, dim upper-case keys, rules); what you wear is a grid of tiles laid out as a body (its right on your left), what you carry tiles by where it hangs (hands, hip, right hip, back strap, the five pouches, quiver, pack and what is in it), at your feet a row under the body. Each thing shows its own voxels side on in full colour (Bar.picture; worn pieces too). A drag carries a copy of the tile under the cursor (the original dims) and lights what it is over, gold where Doll.act would take it, red where not. The bottom bar hides while TAB is open. Same moves and lines as before. | merged 312d43b; live gen 104 |
| #190 | The hub comes alive: talk, a shop, an errand (Ed, 2026-12-18: "holding E near NPCs should trigger... a visual-novel-style text box"; "port over the rack system... a very simple shopfront"; "an extremely simple fetch quest"). game/client/talk.js: each of the six shopkeepers has a short branching talk (lore hints only), browsers and passers-by a line each; hold E by one of the townsfolk opens a box along the bottom (1-4 choose, E/Space finish the line, Esc ends; keys caught before Input), the one spoken to stops and turns to you (Town.hold). The arena rack's places hang on the smithy's walls from `shop-<place>` anchors (tools/tower-city.mjs; rack.js shop mode: other places off, no bars); hold E "buys" with the same swap, what you held goes back on its peg. Errand: the outfitter asks for her parcel, left at the healer's across the canal; pick it up (hold E), hand it over in talk; a corner note tracks it. Page-local flags, lost on reload. | merged 0c68a8d; live gen 101 |
| #186 | Rain no longer blows the lamps out white on wet paving (Ed, 2026-12-18: "the reflectance of the ground really blows out lighting", and a hard edge where an overhang half covers the ground). The lamps' shine on wet ground now rolls off past a knee (WET_FLAME_KNEE 0.25 toward WET_FLAME_MOST 0.55 in render.js) after the wetness is applied, and how open the sky is over a spot is read there and 0.6 m round, so the wet fades in under an eave instead of switching over 5 cm. | merged 2ef9c2f; live gen 97 |
| #191 | Grenades devastating (Ed, 2026-12-18: thrown on an opponent "literally nothing happens", only a spark). Fragments were shotgun pellets that power armour's ceramic turned; now each strikes as the slug gun's slug (480 m/s, fading over 8 m, up to 60 a body close in): on the chest of power armour it kills, at the feet it takes the legs. A thrown hand grenade bounces and rolls and bursts when its 4 s fuse (lit at the pin) runs out, not on contact; bigger fireball, sparks and case scraps every way. | merged 22cf523; live gen 101 |
| #194 | Grenade damage shows at once (Ed, 2026-12-18: "a pretty long delay between them exploding near an enemy and the enemy reflecting the damage"). The server now breaks the place, then strikes the fragments (each ~5 ms, so wounds stream out at once), then the blast's wide push (~0.24 s alone, it used to run first). Fragment items are made and spent in one write per body (a third of the commits). Every page shows sparks off, and blood from, the bodies near a hand grenade's burst the moment it bursts. | not yet merged |
| #192 | Lightning lights the level (Ed, 2026-12-18: strikes should light the level "like mini, thin suns"; the flash only raised the sky and ambient). While a strike outshines the moon it is the key light: from its azimuth, low for a far strike (rakes through arches), high for a near one, up to ~4x the noon sun (storm.js KEY 2.4), with the key light's hard shadows and air shafts. Page only. | live gen 102 (2026-12-18) |
| (snow) | Snow settles on the Tower town (Ed, 2026-12-18: snow fell on the hub but never lay). The snow mesh marked all 409,600 grid chunks of the Tower's 1.28 km field dirty and sorted them every worker run, which spent the 8 ms budget before a single chunk was meshed. Fields over 16,384 chunks now mesh only chunks within 64 m of the eye, nearest first (`G.snowGen`/`snowMade` instead of marking every chunk), and drop regions past 80 m; smaller fields keep the old path. | not yet merged |
| #170 | Load levels in the background (Ed, 2026-12-18, item 2 of the level-loading list). A new place is built on the page a slice a frame (`Place.later`; parse/build are generators) while a worker (`/place-worker.js`) builds it too and meshes its chunks nearest the player first, packed for the GPU and handed over; the page uploads ~60k faces a frame (`Render.addChunks`). `blocks` frames during the build are kept and applied after; no worker/headless draws at once as before. Joining the yard/tower no longer stalls the page ~2 s (cloud: 0.4-0.5 s of build spread over frames, ~130 ms to use the place). | generation 85 (2026-12-18 ~15:20 UTC) |
| #169 | Level plans as cached files (Ed, 2026-12-18, loading item 3). The `place` frame carries `from /place/<name>.txt?h=<hash>` instead of the plan text; the server serves it immutable for a year (gzipped once), `Net.connect` fetches it (later messages held, in order) and keeps it for reconnects. A browser downloads each plan version once (tower 1.1 MB gz). Found: the yard's page digest differs from the server's (same block count). | gen 84 |
| #167 | Faces hidden by neighbours (2026-12-18, level-loading item 1). `Place.mesh` no longer draws a face wholly covered by blocks of other parts (or the ground) touching it, one block or several together (`hidden`, over an index of every block's faces by plane, `hideIndex`, built once a place). Soft blocks, mechanisms' blocks and fallen blocks neither hide nor are hidden; a face shows again when a block that covered it goes (its chunk is already redrawn). Yard 595k → 469k faces (−21%), Tower 700k → 494k (−29%), the old arena −6%; every face left is byte for byte what it was; mesh time about the same (face() no longer allocates). Merging flat runs into bigger faces is held: each block's shade, joints, worn edges and blood are drawn per block face. | gen 83 |
| #168 | Only new block damage goes to pages (level loading, item 4). The `blocks` frame used to resend every block a match had broken whenever one more broke, so it grew with the destruction; now a commit goes as `blocks~`, only the blocks changed since the last (`<block> 0 0` for one whole again), with the whole list only at join and when it is shorter (after R or an arena reset). Pages and native bots apply it over what they hold (`Place.apply(b, list, partial)`, bots `apply_since`); a block the page knocked out before it heard (a burst's bowl, a beam cut) is put back as the server holds it on the next `blocks~` that does not name it. Local Shellshock run: 44 updates of ~19 bytes. | gen 84 |
| #166 | No bare-room flash on joining (2026-12-18: every mode showed the plain square room for 1-2 s before its own map). Until the server's `place` frame is built the page shows a plain "Loading the place…" cover and draws no world. Drawing the placeholder room between the slices Chrome reads a big WebSocket message in was also what held the map back: on a slow-drawing page (cloud swiftshader) Shellshock's 3.2 MB place took 42 s to arrive, 1.4 s with nothing drawn. | gen 84 |
| #175 | Each new duel opponent wears a look of its own (2026-12-18: Ed kept meeting the same opponent). Its face and hair were rolled in the page from the clone's id and form only, so every man looked one way and every woman another. Each spawn (ring, range, field) now keeps a drawn look (`build::draw_look`, a code at or past 2^39 the page rolls from); a spared opponent returns with the look it left with. | not yet |
| (this PR) | Far chunks drawn simply (2026-12-18). On a place over 256 m across (the Tower) the 64 m chunk columns, 3.9 km tall, are cut into 64 m cubes (`Lod.split`, faces cut at the walls). A cube far enough that a 2 m cell covers under 3 pixels is drawn from 2 m cells, past 3 px for 8 m cells, 8 m (`Lod.coarse`: a cell is solid where blocks fill 40% of it or run right across it, so thin walls and floors stay; each side shows the block reaching out farthest that way, so roofs keep their tiles; same-material faces merged). Made a few per frame when first wanted (4 ms budget), whole until then; a cube under a pixel is not drawn. The sun's shadow draws only the cubes in each cascade's box. Place triangles drawn, headless: from floor 40 looking down 1.5M to 0.2M; mid-tower 0.1-0.16M; Hall Square 1.04M to 0.80M (near detail unchanged). `&lod=0` draws all whole to compare; `duelLod()` in the console. Arenas under 256 m unchanged. | not yet merged |
| (this PR) | The Tower's far city given facades and a skyline (Ed, 2026-12-18: the town fell apart past the canal bridge). The ring city's plain houses (`tools/root-city/skyline.js`, spliced by vendor.py, game only) get facades on the sides facing the hub: arcades or doors, string courses, windows with sills and hoods, balconies, cornices, stepped hipped roofs, roof terraces with altanas, cupolas and tower houses; detail falls off with distance (full within 190 m on the first rows, the aqueduct lane and the quarter's edges; one side within 280 m; a few windows beyond). About 140 landmarks on the sight lines and round the rings: domed churches on lit drums, campaniles with lit belfries, palaces with loggias. Windows, belfries, drums and dome lanterns use a new `nightlit` paint (plan `lit`) so the skyline glows at night. Domes and spires push angel/saint sites to `B.statues` for the statues thread. tower-city.txt 72k -> 117k boxes (4.8 -> 7.9 MB). Console `duelHour(h, run)` sets the hour for checks. | not yet |
| #178 | The canal gate, the bridge and the stalls (Ed, 2026-12-18, playing the Tower's hub). The south-bank gate where the bridge lands is a gate of honour in the game (`tools/root-city/game-gate.js`, spliced by vendor.py): a round arch 6 m wide and 9 m high through a 10x14 m stone block, a barrel vault with ribs, gilded bosses and hung lamps, marble columns with gilded capitals, a moulded archivolt with a gilt fillet, keystone, spandrel roundels, a dentilled entablature, an attic with a gilt inscription and finials, iron gates open against the walls, lanterns on both faces, and two niches for saints on the canal face (`B.statues`). The old rectilinear hallway was a stray 8 m house plot standing inside the gate (the south row's plots skip x -5..5, but one ending at exactly -5 let the next start there); it and the diorama's gate house are now built into a scratch Builder, so the random stream and the rest of the city are unchanged. The bridge's cutout: tower-city.mjs's gate-passage carve ran to z -8 and cut a 2.4 m pit out of the bridge's south end; it now stops at the bridge (z -10.4). The open stalls' shutter props stand on the street (they started at counter height, out past the counter). | gen 89 |
| (this PR) | The canal gate, round 2 (Ed, 2026-12-18, after #178 went live: the quay's arcade was cut off by the gate's piers, leaving the healer's stall facing a dead end). The arcade now runs on through both piers and across the vault: a round-headed passage 2.6 m wide and 4.2 m high with moulded mouths (game-gate.js); the bridge's end and its corner braziers, which reached into the piers, are carved out of it (tower-city.mjs, their lamp anchors dropped); the vault's first rib and the open iron gates moved clear of it. | not yet |
| (this PR) | The root city's statues made human (Ed, 2026-12-18: statues like ancient humans, angels on the domes, saints' shrines). tools/tower-statues.py carves them from the fighters' own bodies (yard-statues.py's carving) into game/models/tower-statues.txt: kings and queens 9 m high on the Tower Road (crowned, robed, staff and orb in gilt), a nymph pouring from a jar on the fountain, a bronze angel on the bridge, classical nudes on Lantern Quay's edge, bronze angels on every dome and on the skyline's spires and campaniles (230 sites, carved coarser with distance), saints in the gate's niches and the skyline's fronts, and 12 saints' shrines (altar, pilasters, arched niche, pediment, votive lights) found on blank walls round the hub. city.js's figures and domes' crosses became sites (B.statues). Two smooth materials, statue and bronze (render.js takes 32 materials now). +17.5k boxes. | not yet |
| #183 | Shellshock's yard as a floor of the Tower (Ed, 2026-12-18: "the tower is the main game"; modes become places in it). `tools/yard-floor.py` writes `yard-floor.txt`: a round gallery, the Tower's wall (R 76-82 m) with 16 great arches and a clerestory, the slab above at 96 m torn open over the court, all outside the field. The `tower-floor` anchor (height, drum radius) turns on Vista with `lift` and `drum`: land, clouds and the Tower's drum seen from floor 20 (1.9 km, Ed's placement: end of the barracks, grazing the deck); `&floor=N` tries another. Floor 28 (rootwork) wants overt roots later. Next: melee floor, the ring as a pit in a ruined town quarter, remove the field. | live gen 94 (2026-12-18) |
| — | The wheel: Shellshock's floor redrawn as one round system (Ed, 2026-12-19, picked from the diorama https://claude.ai/artifact/7z4jCGXcfs5HK4UJaC9Gvq). `tools/yard-wheel.py` writes `yard-wheel.txt`, replacing the square yard, its moat and its decor files: a round keep (30 m, five storeys with stairs, a second tier, turrets, spire) on a 3 m plinth; a sunk garden ring with four bridges; a cloister deck on columns; 16 bays of groves and ruins under eight raised spokes; steps up to a 3 m gallery under the arches with three collapsed gaps; four perches out through arches over the drop with a prize sniper or gatling laid at each tip every round (`prize-<n>`, strew.rs). Spikes 60 m down past the edge. Arch sills raised to the gallery. | live gen 105 |
| — | The wheel seen from its edge, and lit at night (Ed, 2026-12-19 playtest). The Tower round the floor drawn as a building (vista.js `towerMesh`): storeys every 96 m with cornices, pilasters, a great arch to each bay and windows (some lit at night); under the floor its undercroft down to a broad terrace 59 m below (where the floor's unseen ground lies: a fall lands there and kills), setbacks to a plinth in a moat and a town in rings out to its wall (domes, campaniles, an aqueduct); above, the drum narrowing to a crown, its floors inside torn open over the shaft. The ground's slab is no longer drawn on a Tower floor (place.js). Clouds: the deck's foot lifted 170 m over the floor and lit from below, broken and heaped by region; fair-weather heaps far below; the Tower stops the clouds behind it. The duel's racks and stands moved far off. Lights: 25 fire bowls, 112 torches, sconces and hanging lanterns, 24 candle shrines (`brazier-*`, `lamp-*`, `candle-*`, `wick-*`) and fireflies over the garden and groves (`fireflies-*`, a new glow kind). | PR open |
| #189 | Bullets bite into walls (Ed, 2026-12-18: marks were decals). Slice 1: a round carves a crater into the face it meets, in 20 mm cells, by what it bored (energy over the material, as before) and its calibre: a pistol a 3x3 chip, a rifle a 7x7 crater, a sniper an 11x11 one 16 cells deep; timber a clean hole with splinters, earth a hole and a puff, a bolt a seared bowl. Rounds into an old crater bore on from its floor; a block thin enough gets a hole and a spalled or splintered exit. Kept per face cell beside the paint (Paint.bite, a second R8 atlas) and drawn by following the eye into the pit in PLACE_FS (no remesh). Every page carves what it sees (own rounds and tracers); not yet kept by the server (joiners miss old craters), holes not yet seen or shot through, worn blocks not yet weakened (slices 2-3). Earth stiffened: shot.earth_mj 1000 -> 6000. | merged; deploying |
| #210 | The Tower raised to the design's 100 floors (Ed, 2026-12-20: "I thought the original design included 100 floors?"). tools/tower-plan.py builds floors 40 to 99 and the roof at 9.6 km in the coarse concept's bands ("The Tower, coarse", variant II, Broken): the fall (floors over 39 caved in on one side, rubble heaped on 39, the stair standing in the void), the galleries (24 tall arcades, a mezzanine shelf), the open side (the big tear, floors 52 to 72, half the drum gone, 80 blocks of masonry afloat), the bent halls (walls swelling and twisting course by course), the ringworks and the spire (the drum narrowing 41 to 25 m, dark stone, slits a quarter lit at night, balconies round it), the boss's dome on the roof and an arcaded ribbon of wall climbing 800 m on past it. From floor 40 the drum leans east, 36 m at the roof. Where a tear takes a floor's stair, an iron chain climbs through a hole in the slab above (24 floors, 32 to 35 and 52 to 71); from floor 79 the stair goes round twice a floor round a smaller square. Poses may be 12 km out (was 5). The page's PageUp/PageDown and readout go to 100 and follow the lean; the wheel's vista draws the Tower on to floor 100. The Tower is also as wide as its fighting floors' shells now (Ed, 2026-12-20: one width): the drum 164 m across (R 76-82 m) from floor 4 to the ringworks (72 to 50 m in the 80s and 90s), and its foot too: city.js (the diorama's source, re-vendored) puts the Tower's axis 45 m further south (TZ -175) with the moat's apothem 175 m, so the moat's north side stays on the hub's canal and the Canal Quarter doesn't move; the first span's frame, keep tiers, piers, ramp, podium, portal (99.5 m out), curtain wall and gate towers twice as far out (TK 2), 24 bays, a fifth ring of tenements on floor 1; the ring city starts 45 m further out, four skyline landmarks moved past the moat; the Tower Road keeps its place from the canal. Hall Square's start anchor 197 m north; the page's gate court spot (0, 66). Pit and Gallery unchanged (plan coordinates). tower.txt 113k boxes (6.3 MB), tower-city.txt 142k (9.6 MB); the whole Tower place 388k blocks; 30 of render.js's 32 materials. | live, gen 116 |
| (this PR) | Follow-up to #210: the hub's passers-by walks (walk-*), the smithy pegs (shop-*) and the errand parcel move 45 m north with the widened hub (tower-city.mjs HUB = MOAT - 130; gear::PARCEL_AT, Talk.PARCEL). | not yet |
| #214 | PR 213, piece 1 (the outside perf branch landed in parts, Ed 2026-12-20): server combat CPU. Grenade fragments hit-tested through two levels of boxes and capped as they go; each fragment's target placement kept across a chain and refreshed from fold3's change stream; one tuning snapshot per strike; block changes read per block; sever's spawn rows as arrays; armour cells carry their material; the shot's reply sent once it commits, before any grenade chain it set off. Schema 30: `tissue_cells` and `material_cells` views (mass, buoyancy, worn weapon length) appended last, so stores keep their keyspaces (format stays 102; a main store opened clean). Rust failures identical to main's (9 lib, 44 server, pre-existing). | not yet |
| #215 | PR 213, piece 2: server-to-page updates and sockets. kit ws: prepared frames shared by reference, deflate only when a socket asks, batched handoffs, buffered reads, the `ws:` minute line rotated outside the lock. Feeds: voxel changes drained every quarter frame in order, snapshot feeds paced to half a frame, loose pieces and stand pieces sent as changes, quiver ranges (`&quivers=1`, opt-in), rack published from the inventory worker. Bot helpers run only for groups with bots (retired when a group empties). Join answers carry `X-Clash-Plan` so the page fetches the map during join; worker scripts served by content hash. Left out: the motion window and respawn refusal (blows still judged as before). | not yet |
| #216 | PR 213, piece 3: the page. Bot nav graph: corner ground samples found in one lookup on the shipped grids (core.wasm rebuilt here from source: byte-identical to the outside build); player-only deathmatch pages build no nav. Map loading: one shared quad index buffer, upload batches bounded by faces and chunks, Tower meshes split in the worker. Snow heights built directly; sky map patches only the changed rectangles; arena chunk and shadow culling; blood and grid floor updates local to what changed; flinch feedback for a refused shot. Headless check: Tower and Shellshock load with no page errors. | live, gen 119 |
| #225 | Shellshock edge falls (Ed 2026-12-21: a crack by the gallery dropped him onto the floor's roof; bots walked off the edge into the void). The spikes' 4 m ground cells were cut out from under the gallery's broken spans and beside the perch planks (a cell under any box's middle is cut whole), so a fall there met nothing and `place::hold` lifted the body onto its lowest top, the ceiling 100 m up; yard-wheel.py keeps the ground under every box reaching past 61 m, and `lowest_top` counts only tops inside the field. Bots: fleeing (or losing with you below) never routes a deadly drop (`fall.lethal_mm`), and with no way found the router no longer walks straight off one (Nav.route / pose.rs `deadly_ahead`). | live, gen 122 |
| (this PR) | 16 fighters in a deathmatch, behind a setting (Ed, 2026-12-21): `bodies::MAX_FIGHTERS` 6 -> 16 and a live knob `dm.seats` (2 to 16, default 6) for how many seats a match fills; `dm.bots` now goes to 15. Raise both on a running match with `set dm.seats 16000` and `set dm.bots 15000`. The bots' host ghost moved 7 -> 99 and the strewn-corpse id 9 -> 98 (inside 16 they clashed with seats); the meadow's pack stays four. Native bots go on two threads once a match has more than 7 (`bots::ONE_HOST_BOTS`; `CLASH_BOT_HOSTS` still overrides). Wounds go as `wounds~` changes (new/changed lines, a bare `<body> <seq>` for one gone) instead of every wound again at each new one; page and bots apply them over the last whole set. Local (cloud 4 cores, Shellshock, 15 bots + 1): bots 16 ms a beat on each of 2 threads (36-39 on one), server 71% of a core, page 40 KB/s (66 before; wounds 34 KB/s -> 0.4). Not measured: 15 real humans, page render cost of 15 bodies, the live box. Tests that used body 7 or 9 as "not a fighter" now use 17 | not yet deployed |
| (this PR, worn stock) | Picked-up gear stacks and is worn (Ed, 2026-12-21): a bandage roll or a hand grenade taken up joins the stock worn on the body, up to 16 each, not the carried slots. Rolls past the belt's five go in a band of loops round the waist (bandage::MORE_FIRST 48.., 11 more, torso frame), grenades past the belt's two on a bandolier over the left shoulder, seven down its front and seven down its back (grenade::MORE_FIRST 32.., 14 more). Each is drawn (belt.js, main.js drawFrags; draw ids 8600000 + 64 × (body − 1) + slot), primed or wrapped from in turn, and a blow or round that meets it sets the grenade off or knocks the roll away, so a body hung with 16 grenades is 16 places to be blown up. Past 16 they go to the carried slots as before. TAB's belt row shows alike things as one tile with a count. A carried part that is mostly one organ or bone, bare of skin, is named so (brain, heart, lung, guts, stomach, liver, spleen, bone; gear::remains_name). A carried armour piece is named as the piece it is ("mail helmet") in its suit's colour, and a loose piece can be dragged from your feet into the slots or pack. Still: wearing a carried piece means dropping it first; spilled organs are page-only gibs, not takeable. | not yet merged |
| #229 | Dead fighters fall by themselves: a match body laid while still upright (a bot at its death, a player at respawn) no longer arrives already at rest, so its ragdoll falls without a second hit. A lying body with only small jitter goes to sleep, and when more ragdolls move than `rag.awake_max` they take turns. Left: a body lying flat in midair is still taken as settled | live, gen 124 |
| #230 | Rounds in flight skip ranges of a body's voxels they cannot reach (`contact::FlightIndex`), with the same hits as before; core.wasm rebuilt | live, gen 124 |
| #231 | Bots looking for cover or high ground score the spots first and trace sight lines best first; same choice | live, gen 124 |
| #233 | Map building in the page marks ground cuts once and emits masonry without temporary arrays; all eight places build the same blocks. The Tower gains only about 7% | live, gen 124 |
| #237 | A bot helper that restarts copies a saved walking map of the undamaged place and replays the damage onto it, instead of building it again (ms rather than 1 to 3.5 s after ordinary damage). Three places are kept, about 30 MB. The first start still pays for a full build | live, gen 125 |
| #238 | A grenade's fragments settle once per fighter instead of once per fragment, so a chain takes about half the server time (about 390 commits down to 25). Kills and breakup match the old rules within a few percent. More worn grenades go off: a caught bystander is left with one unexploded far less often (14 of 600 trials, was 137). A second shot during a chain still waited, about 110 ms at the median; #243 lets shots land between two explosions | live, gen 126 |
| #241 | The page and its worker read the Tower's generated boxes without splitting each line; all eight places build the same blocks. Reading the Tower's plan takes about half the time | live, gen 126 |
| #243 | In Shellshock, one shot already waiting on a player's connection can land between two explosions of a grenade chain, so a player can fire and then die to the next grenade. A second shot into a chain registers in about 51 ms at the median, was 77 (24 paired local matches). No delay is added between explosions. The worst case is still open: one large burst can hold a shot longer | live, gen 127 |
| #248 | Bots aim for the storey they or their foe stand on, not the ceiling (they searched the whole map and failed every beat: half the server's CPU with 15 bots); the painted filter costs half as much for the same picture; strewn loot waits for the server's place before it falls | live, gen 129 (2026-12-23) |
| #249 | Damaged walls are drawn again in the place worker instead of on the page. With 15 bots on the worn wheel the page spent about 42 ms on each change (11.8 s of a 35 s match); now under 1 ms, to put the finished chunks in. The walls come out byte for byte the same (wheel, Tower, resets). A falling piece shows by itself until its chunks come. Without the worker the page draws them as before | live, gen 130 (2026-12-23) |
| #250 | Walls already damaged when a page joins or respawns come from the place worker with their damage in them, instead of being drawn again on the page at once (0.35 to 1.3 s on the test machine, more the longer the match). Changes that land while the place loads go to the worker too | live, gen 131 (2026-12-23) |
| #256 | The Mausoleum (the melee deathmatch's second floor). Ways in and out: a curving stair and a ladder in the well, the bowl's, chapels' and gallery's steps low enough to walk up, the gallery reachable (its deck closed over the stairs). The weapons, which hung in the air over the well, on iron rails across the twelve pillars round it. And the whole floor worn: moss, rain stains and chipped edges everywhere, burial pillars with niches of skulls and carved weeping faces, veiled, headless and skeletal statues, saints in the chapels, pointed ribs under a broken vault hung with ivy, candles, a face in black water at the well's bottom (`tools/crypt-floor.py`, needs numpy and scipy). 204k blocks, 552k faces, 7.8 MB of plan (was 155k, 282k, 1.1 MB). Candles take their share of light at noon from their anchor (`candle-*`, fourth number). A new store for the match (`deathmatch-mausoleum`), as its blocks moved. Left: the plan is not fetched ahead as Shellshock's is (the server picks the floor at the join) | live, gen 138 (2026-12-23) |
| #247 | The wheel, worn: Shellshock's floor given one pervasive treatment instead of single set pieces. Moss over every floor, rain stains down every wall, rust, iron railings along the edges, worn stairs (12-tread great steps for the 0.5 m ones, round garden stairs, horseshoe stairs at the cloister), chipped and heaved slabs, round tree crowns, lamps that light the bridges, ivy and roots hanging from the ceiling's hole, and 147 carved figures (`tools/wheel-statues.py`: angels on the turrets, bridges and arcades, 13 wall shrines, garden and cloister figures, 4 fountains). The plan's `wear` line takes a fifth number for whole-place weather. 257k blocks, 919k faces (was 89k blocks); chunks past 45 m skip their sliver faces. Bots now climb from the field to the gallery and the cloister. NOT measured: frame rate on a real GPU. | live, gen 128 (2026-12-23) |
| #251 | Blood back on the floor. Blood stored by the server is laid when the page's place is in (since #170 it came first and most was dropped, so the floor was wiped at every respawn), dark rather than dried brown; a body's drips fall clear of it (they landed where they left, for ever, and no pool formed); a corpse runs out over 30 s; a hand grenade sprays blood where it tore flesh (lost in #238); cloth no longer stops a wound bleeding; thin spatter shows on the worn wheel's moss; twice the painted cells kept | live, gen 132 (2026-12-23) |
| #252 | Shellshock's arena loads sooner: its plan is fetched while a body and kit are chosen, the place worker draws it and the page builds it from before the join is answered, faces are gathered in growing typed arrays (same meshes, under half the time: 5.2 s to 2.0 s in node), and the server compresses the script and plan at start. In a cloud browser the loading cover goes after about 5.6 s, was about 8 s. Left: the weather grid and the far view are made in the frame that takes the place over (about 0.5 s there). | live, gen 133 (2026-12-23) |
| #254 | A respawn in a deathmatch goes on in the same page instead of loading it again: the server says where the new body stands, and the page puts its own state back to a fresh start and answers for that life. Back in the fight in 0.7 to 2.3 s instead of 4.2 to 7.7 s on the test machine (15 bots, no GPU), and the blood on the floor stays as it was. A match reset still loads the page again | live, gen 134 (2026-12-23) |
| #303 | Learning the old words, the town's first part (words.js, tools/tower-words.py makes tower-words.txt; the design is the names document's "Learning the words"). Eight carved stones about the town each show what one old word means, and five old names and a crew's chalk are cut where you pass them. TAB has a page for them, Words: each name in its pieces, what is known in English under it, and a blank can be pencilled with a guess (a name's guesses are inked together, when all of them are right). Nothing on the main path needs it. What reading gives: a dry road under the canal to a room below the houses and a yard behind them, whose door asks which way out is; the crews' way of turning words, which opens their chalk and a stash under a ladder; more to say to four of the townsfolk. A carving there tells the first of the buried world. A new game starts with an empty book. Left: the other town fragments and the Tower's own languages, a trap that reading warns of, more people who care what you have read | merged (2026-12-26), deploying |
| #301 | The game no longer freezes after the giant crab is killed. The new crab that replaces it is made a man and then a crab, and a page that got the two apart kept it for a man: every frame threw, so the picture stood still and nothing was sent. A page now tells what a body is by any of its voxels, not the first. A dead crab is no longer smelt as food with a man's bones, and the blood's grid over a body has a most size. | PR open |
| #297 | The first new match after a server restart no longer freezes the server: putting the emptied racks' weapons back held the store for 10 s and more, and every save waited behind it. Each item's voxels are now written once, in key order (fold3 sorts a transaction's writes again at each one out of order). 13.3 s to 0.15 s on one cloud core | live, gen 168 (2026-12-25) |
| #294 | The town is lighter on a Mac's browser, after Safari kept ending the page on the walk from the North Gate. The renderer now asks for `flat` values from a triangle's first corner (`WEBGL_provoking_vertex`): without it Safari rewrote the index list of nearly every piece of the town on the graphics card every frame. And the place worker lets go of its hidden-face tables once the town is drawn (about 600 MB; the first damage after makes the parts it needs again). Left: the page itself still holds about 600 MB for the town, and a big window draws about 3 million triangles there | live, gen 164 (2026-12-24) |
| #289 | The server's image is about 40 MB smaller: #285 and #288 together made it 201 MB, and the host takes 200, so they could not go live. Node is out of it; it was only the matches' old bots helper (`CLASH_BOTS=node`), unused since #95. The server also starts without unpacking it first. | live, gen 161 (2026-12-24) |
| #302 | Trees in fog no longer show hard pale blue patches (seen after #287's dots). The fog is worked out for one pixel in 16 on a Retina screen, always at the same place in the dots, so it saw the leaves and never a gap; each sample now falls elsewhere in the pattern, and a gap with none near looks further out. The clouds' and far haze's pass (`vista.js`), at half size, was laid over the scene with no look at what is near, so the sky's haze covered leaves, railings and other edges; it is now joined by depth. Left: not seen in Safari, not timed on a real graphics card | PR open |
| #287 | What lets light by is drawn in fine dots, as the see-through gun is, not blended: leaves, ivy, weeds, wax, water, breath, smoke and the tips of flames. Each block of leaves has its own pattern, so a tree's edge lets the sky through and its middle is still a tree. The solid water of the canals, pools and the crypt's flooded floor shows its bed. How much each hides is one list (`THIN` in `place.js`, by material name); past 40 m leaves and water are solid. Only pieces near by with such a material take the dotted depth pass. Left: not timed on a real graphics card; the raymarched fog, the start screen's clouds and window glass are as they were | live, gen 159 (2026-12-24) |
| #295 | The giant crab's shell cracks. A heavy swing of a mace, sledgehammer, morning star or pickaxe breaks plates out of it, wider the more it is wound up, with cracks round the hole; a quick swing wound up all the way cracks it, and breaks out what is cracked already; a pick counts double. A quick swing not wound up, fists and a sword's flat do nothing to it, and an edge cuts it as before. Before, a charged mace dented some 60 of its voxels a blow and no number of blows took one off. It is one line in its file (`cracks`, docs/creature-format.md; `strike::crack`), so any creature's shell can have its own. No store changes. Left: there are no grades of metal (steel, mithril, adamantine) that would crack a tougher shell, and no war pick, only the pickaxe. | live, gen 167 (2026-12-24) |
| #298 | Weapon metals and practice weapons (`game/src/forge.rs`): every melee weapon in wood, brass, bronze, iron, steel, high steel, star iron, mithril and adamantine. A harder metal bites deeper into armour, bone and shell and its edge lasts longer; a keener one cuts deeper; a lighter one lands with less behind it. High steel, star iron and mithril put a broadsword's heavy stab through light plate; adamantine goes through heavy plate, and cuts mail. Wood has no edge and lands at 0.4 of its force: bruises only. The weapon lab builds in all of them, and `recast <metal>` changes a whole design. In play: the ` menu's "held weapon made of", and Brannoc remakes what is in your hand, up to high steel. Refused in the deathmatches. Open: a way to earn star iron, mithril and adamantine; made-up materials in the lab | generation 168 |
| (this PR) | Sawatsa, which people call high jade: the material above adamantine. A stone, under half of steel's weight; a quick cut or stab goes through heavy plate almost as if it were not there; its edge does not dull; a light head, so a poor mace; it rings with a long clear note. Edges and points harder than steel now cut into shields: a sawatsa sword's quick cut parts a round shield, its heavy an iron-faced kite, adamantine takes two heavies to a round one, and a cut shield covers only what is left; steel is stopped as before. In the weapon lab and the ` menu; Brannoc knows of it and cannot make it. Open: a place to find it; its other names (court, Tower floors) | PR open |
| #288 | The creature lab, slice 3: the giant crab fights back. Come within 3.6 m and it raises its claws and clacks them; stay, or hurt it, and it comes for you for 25 s, sideways when far and any way when near. It crushes with the right claw (blunt, throws you back a metre or two), slashes with the left (an edge that takes an arm off), and rears up and drops on whoever is too close to claw. Each attack shows 400 ms or more before it falls, its aim held once it does, so you can step out of it; a held weapon or shield stops it as it stops any blow. A claw cut off or a leg short, it uses what is left; pain weakens it. What strikes, when and how hard is one line in the creature's file (`blow`, `docs/creature-format.md`), judged by the server (`game/src/maul.rs`), so the next creature needs no code for its attacks. Fixed: since #280 the crab's legs stepped the opposite way to the one it moved. No store changes. Left: a claw whose nerve is cut but still hangs on swings without hurting; it comes straight at you, with no way round walls; only you are its enemy (the dogs and deer are not). | live, gen 161 (2026-12-24) |
| #280 | The creature lab, slice 2: real bodies. A creature from a file has a body in the game with as many parts as the file gives it (`game/src/plan.rs`, `game/client/plans.js`), each struck, cracked and cut off by the same rules as a man's, with its own organs, nerves and materials. The giant crab stands in the meadow (`/?meadow=1`): 37 parts, 105,589 voxels. It ambles sideways, turns to face you, limps as it loses legs, sinks when it cannot stand, goes limp when dead and leaves its body lying. Heavy blows, bullets and a cut to the brain tried in the browser; `--example crab` strikes it without the page (20 to 40 ms a blow on the test machine). The dog and deer keep their hind legs: their parts hold where they touch as they stand (`dog::welds`), not by lines one voxel wide. People are as they were: every recorded blow answers the same. No store changes. Left: the crab does not fight back yet and dies by a man's rules (slices 3 and 4), its blood is red though its file says blue, nothing crushes it or counts its falls, it cannot be grabbed, the bigger creatures (the 4.5 m giant, the hydra) have no bodies yet. Found: `wire::the_c_s_and_h_entries_parse_as_before` was already failing on main (its recording was made again in #262, its figure was not). Not measured: frame rate on a real GPU | live, gen 155 (2026-12-24) |
| #275 | The creature lab, slice 1: sculpt and look. A creature is one plain-text file (materials, any number of parts, shapes, layers, organs, nerves, joints, colours, what is expected of it: `docs/creature-format.md`), read and turned into voxels by `game/src/creature_lab.rs`. A checker says in words what is wrong and where (loose pieces by the game's own sever rule, limbs no brain reaches, toppling, joints that go into the body, bare organs). `/creatures` turns, peels and cuts them open, and shows them walk on planted feet (inverse kinematics, `creature-motion.js`) and attack: the moves are lines in the file too, and `game/bench/creature-motion.mjs` finds slipping feet and limbs that go into the body. Three made: a crab with a hard shell and soft insides, a 4.5 m skeleton with three gems and a cleaver, a five-headed hydra with a brain in each head. None can fight yet: a fighting body is still a man's 16 parts (slice 2). Found on the way: any cut anywhere on the dog or deer dropped both hind legs (mended in the next row's work) | merged (2026-12-24), not deployed yet |
| #272 | The town, lived in. Every front and empty lot seen from where people walk that #271 left bare: about 1,700 house sides on the streets and alleys round the Pit, in the Rag Warren, by the North Gate, along the canal and inside the Tower get windows storey by storey, shutters, balconies, hung-out timber rooms, washing, pipes, wall ties, shrines, doors with lanterns, shops, walled-up arches, floors rebuilt in another stone and mended patches (tools/tower-lived.py, the nearer a way the finer). On the ground: mended paving, wells, trees, kitchen plots, drying yards, stalls, broken columns, statues; seats, torches and masts on the Pit's terraces; people living in the burnt block's black walls. The ground-floor city's new lanterns burn by day. About 97,700 more blocks (20%), 26% more faces; the town takes about a third longer to mesh. Not measured: frame rate on a real GPU | live, gen 148 (2026-12-24) |
| #269 | Back from a match the inn and town are full again (the page never asked for the townsfolk's bodies when it went straight into a life already going), and a match starts smoothly: a join to the live Shellshock was sent 12,367 items, about 70 MB unpacked, mostly gear earlier matches had left. A new match clears the last one's outfits, packs and grenades (`clear_worn_ahead`), a store holding leftovers clears them as it opens, armour stands nobody can see are not sent, and the lowered resolution no longer goes up and down every 3 s. Deathmatch, Shellshock and the Meadow are off the title. Left: every fighter still has 56 stand pieces in the store; corpses' gear stays until the match ends | live, gen 146 (2026-12-24) |
| #271 | The town, worn. The built-up parts of the Tower's town (Hall Square and the quay, Tower Road and its stair, the ground-floor city, the road to the Pit and its rim, the Shooting Gallery's street, the North Gate) get the Mausoleum's treatment: rain stains, moss and worn edges over brick, bands and great stones (`wear` with a fifth number 2; `dry` boxes keep the shops and the inn out of the rain), and about 81,000 more blocks (20%) from tools/tower-worn.py: statues, carved faces, frescoes, glyph panels, stepped-fret paving, wall fountains, doors and windows on blank walls, ivy, market goods, half-buried stone heads. Place shader up to 56 materials. Not measured: frame rate on a real GPU | live, gen 145 (2026-12-24) |
| #270 | Shellshock's keep, fought from. Its stairs have 500 mm treads and the bots' map holds ten places a column (it held six, the keep has nine, so its lower floors were missing), so bots climb from the deck to the roof. Upper windows open to the floor behind a low parapet; bots with long guns go up to 41 marked places (`vantage-<n>`), shoot from there, change windows and come down when idle (`vantage.rs`, `clone.vantage`). Six spawns inside, one spawn in three drawn there. A bot with a gun needs a clear line to fire: they shot at walls. New store `shellshock-keep`. Left: how hard the snipers are is not tuned against a player | live, gen 145 (2026-12-24) |
| #300 | The page asks far less of the machine (the laptop ran hot). At most 60 frames a second, 30 with the window behind another or the menu up, and at most 1.5 pixels to a CSS pixel (`power.js`; Esc menu, Picture: cool or full). Bodies far off are drawn from cubes of 2 or 4 cells (`coarseBody` in render.js): in Hall Square 1.41 million cubes a frame became 0.29 million. Doors, boats and other moving parts out of view are no longer drawn, for the eye or for a light. `tools/gpu-cost.mjs` times a frame on a real graphics card. Next candidates: what stands behind walls is still drawn | PR open |
| #296 | The Shooting Gallery, a house with a life of its own (tower-gallery-house.py, gallery.js): the crews' house along the lane, with the slate room and its bar, a gun room, a cold room, Left Things (where what the losers had on them is kept to be asked for), a kitchen, an office, two waiting rooms, bunks, a loft half under the sky, a covered stand over the lane that fills at night, and under it all the old ball court the lane was dug from. 15 named people and a crowd with days, pairs to overhear, things to look at, a story with three endings (two names on the slate, one filed pin, and the old game that settled things before guns did), smaller ones (a widow's boots, a letter about the ring) and one left open (the thumb), told to the town through regard.js. By day the guard still bars the gate, but the house's back door leads to the yard. The renderer kept only the first 12 indoor boxes (`DRY`), so later houses got rain stains inside: 20 now, 16 used. Left: other players do not see its people; the opponent in the lane is still the Pit's fighter; frame rate not measured on a real GPU | live, gen 166 (2026-12-24) |
| #291 | The buyer's, a house with a life of its own (tower-buyer.py, buyer.js): the old weigh house on Hall Square, on its own plot and the narrow one beside it. A balance taller than a man hangs through three floors and an attic; counter and wall of goods, strong room, assay room with a night hatch, pledge room, the bench where names are taken off, kitchen, a landing of old things that look new, bedrooms, a yard shared with the inn's back door. 9 named people (a tenth in one ending) and customers by the hour, pairs to overhear, about 20 things to look at, two stories (the sealed note, three endings; the names in the attic, two), told to the town through regard.js. Tull weighs what is in your hand, in the old count. He does not buy: the game has no money yet. | live, gen 163 (2026-12-24) |
| #290 | The town remembers you: one shared memory of deeds for every house (`game/client/regard.js`; its head says how a house adds its own). A deed (a story's ending, an errand, a blow, a killing) is kept with who saw it; word goes round in hours by the ways people meet (the bar hears most things the same night, the whole town in a day or so), and each circle (the inn, each shop, the Hall, the Wardens, the crews, the street) makes up its own mind, a deed that warms one often cooling another. Shown only in what people do: a thing said to you once on greeting, Joss on what is being said, the news, pairs overheard at the bar and in the street, no room or a pie kept back, and in the end the door. What nobody saw stays with you, unless you lose it: dice at the inn's gaming table (`dice.js`, the third stool), the Landing, to nine and no further, played for true things. The inn fills when it rains or snows and empties when it clears. Gaps: a page's own town, as before; the Wardens' minds don't yet change what they do (they still chase only what is fresh); the Hall, the buyer and the gallery have opinions but no stories yet | generation 162 |
| #283 | The inn's cellar and its last two stories. Under the stairs a locked door goes down fifteen steps to casks and hams, then a vaulted night room under the taproom (crates, a card table, coals, a board of dead climbers' boots) and the old drain the crews come in by from 22:45 till 4. Odo lends that key or the seventh room's, one a night. Aldis's husband's ring is in a crate: it can go to Aldis, with or without what Maren of the crews saw him do, or to Joss, who owes the crews; the crews can be kept quiet for one favour, or told to Sergeant Hask. Each story ends three ways, shown from the next morning in who sits where, what is said and what is left in the cellar, and Pell the pot-boy's place depends on both. Gaps: the page alone keeps the lock; the drain can't be left by; what is in the cellar looks the same after the Wardens clear it, only the words change | live, generation 156 |
| #267 | Getting about in the inn. You were drawn 0.5 m wide and walked as 0.8 m, so gaps you could see through stopped you (0.69 m between the bar and the round table). In the inn your hull is as wide as the body now; outside it stays 0.8 m, as do the other places. Doors: anybody within about a metre of a swinging one stalled it half way (its boards' reach was taken as a 1 m ball), and under half open it blocked like a shut one. A door now lets you by as soon as it starts to open, brushes past whoever stands near, and is held only by a body standing in the doorway it shuts. This holds for the ring's doors too. Left: a door swings through you rather than away from you; the town's other houses keep the 0.8 m hull | live, gen 144 (2026-12-23) |
| #266 | Walls and floors in a worn place (Shellshock's wheel, the Mausoleum) are shaded in about half the time. The weather finds its moss first and leaves out the stains under it, works each noise out only as far as it can change anything, and the plain pattern that was laid and thrown away is no longer laid; each piece of the place is told which flames reach it, so its pixels look at 2 or 3, not 28; the wet sheen uses the sky and sun already found. On an M4 Pro at 3456 x 2000, four wheel views at night in the rain went from about 31 to 25 ms a frame and four town views from about 28 to 26; no pixel off by more than 12 of 255 on the wheel, or 1 in the town. Skipping pieces hidden behind others was timed too and left out: at most half a millisecond | live, gen 143 (2026-12-23) |
| #265 | The painted look reads 41 places a pixel instead of 81 on Retina screens, its weights fitted to the same picture (about 0.3% of a wheel frame off by more than 12 of 255); narrower brushes are as they were. Path searches guess the way left in eight directions, not a straight line: 14 to 39% less time a search over every pair of spawns on the three arenas, every route the same length, and fewer given up on. Not timed on a real graphics card; known: a see-through gun shows its dots faintly | live, gen 142 (2026-12-23) |
| #264 | You could not get through the inn's front door: walking in, the edge of the doormat asked for a step up, the door frame left no room for a whole 0.3 m step over your head, and the step was refused outright. A step now rises as far as there is room (movement.js), and the frame is 15 cm higher. The two leaves open and shut together on one E, one alone being a tight fit. A door drawn open for one of the inn's people lets you by as well | live, gen 141 (2026-12-23) |
| #263 | The inn, slice 4: the first two stories, the seventh room and the torn page (tale.js, talk.js), three endings each, crossing in the page. What you choose shows the next morning: who comes, where they sit, what the guest book says. Things to look at with E, a door that is locked and can be knocked at, talk overheard near two who are together. Left: slice 5 (the cellar, the last two stories), slice 6 (a house that remembers); the lock is the page's own, not the server's; another player still sees you standing when you sit; no eating sounds | live, gen 139 (2026-12-23) |
| #260 | The inn, slices 2 and 3: 21 people with a day of their own (inn.js), a day crowd and a night crowd who walk in, climb the stairs, sit, drink and sleep; seven new regulars to talk to. Bed and board (board.js, board.rs): stew, ale or bread ordered at the bar, carried, eaten with E, better sitting; a hot dish warms you for minutes; a room or a bunk for the night, waking mended. Known: seats are drawn-only (another player sees you standing); no eating sounds yet | live, gen 137 (2026-12-23) |
| #259 | The inn on Hall Square rebuilt as a place of its own (slice 1 of 6): three walkable floors round the aqueduct's pier, whose stone is its hearth; 19 doors on E; a barkeep and a cook. The server's warmth now counts hearths, fire bowls and candles everywhere (it knew only street lamps). Place shader up to 48 materials. Next: people by the hour, then bed and board, then the stories, the cellar, and a house that remembers | live, gen 135 (2026-12-23) |
| #258 | A wound works out only what lies near it. The page keeps each body as last built (Voxels.cache: a slot a voxel, its shading, blend, baked instance and hidden faces) and redoes shading within 2 cells of a change, reddening and joint caps within 4, and only the joints it touches; a living fighter's is no longer dropped after 10 s unhurt. The same arrays as a whole build for bruises, crushes, stabs, slashes, severs, arrows, javelins, thrown axes, bullets, pellets and blasts, and for every body in live melee and gun matches with bots. On the test machine an armoured body takes about a third of the time for most wounds and half for a slash or a sever. Left: a grenade that opens many wounds at once still costs most of a whole build; making a body for the first time costs a little more. | live, gen 136 (2026-12-23) |
| #262 | Melee swings you can aim and feel. Crouched, every blade slams overhead to the floor (`slam`), spear and dagger plunge at it; crouched and strafing, a blade cuts low at the legs from that side (`low-sweep`, `low-backhand`). Strafing always gives that side's cut or thrust, two-handed heavies included; spear jabs turn the waist 8° to their side; backing off chops. Slashes, thrusts and slams gather speed, a blow stopped short springs back, heavies sink the knees, and the player's own blow on stone jolts the view. Core and bots pose the same swings (4,752 compared, identical). Known: a dagger's or ice pick's point stops 8 to 14 cm above the floor (the arm's limits) and counts as touching it. The recorded swings (sword, one-handed, spear, strike and shield lines) were taken again from the new ones on the owner's word | |
| #257 | The way into both deathmatches from the Tower's town: the Usher, by the inn's hearth (anchor `keeper-usher`), sends you to the wheel (Shellshock) or the old halls (melee) from a talk (a choice's `go`); the match's kits open over the town with your own body, and the match's Esc menu has Back to the inn (`/?tower=1&at=inn`, anchor `usher-back`). Your town body, its gear and hurts wait in its own arena; the town keeps its hour and what was said (`Room.keep`). Coming back from the meadow with a life in progress now puts you at the North Gate, not Hall Square. Left: Deathmatch, Shellshock and the Meadow come off the title once this is played. | live, gen 137 (2026-12-23) |
| #261 | The ground at the city's four great gates. The paving stopped 460 to 480 m out and the ground past it lay at the canal's bed, so you dropped 4 m on the way out of the North Gate (and inside the wall at the other three). The paving reaches the wall now, and a 12 m road carries on out of each great gate at the street's height until the land meets it (tools/tower-plan.py). `place::the_tower_builds_with_the_root_city_at_its_foot` fails on main too: it expects floor 1 at 8400 and finds 8450. | live, gen 138 (2026-12-23) |
| #273 | The town's people can be hurt. The walkers and the stalls' browsers on the square, quay and road become full bodies (harm.js; `town` line, fighters.rs `add_town`) when you could reach them armed, aim at them, or a fight is near, in the look they were drawn in, at most 6 at once, and go on with their day until something happens. Struck, half of them run, one in four begs and one in four comes at you with fists: a mind of a few lines, 0.05 ms a frame on the test machine against about 2.5 for a fighter's. Those who see it run and shout, and two Wardens in mail, with spear and kite shield, who walk the square and the quay, come for you by the streets (the town alone is mapped, `Nav.create`'s `region`). They keep the full mind. They lose you after 40 s unseen and know your face for 5 minutes. The dead stay gone until R. Left: arrest and a prison, belongings to loot or lift, the keepers and the inn's people, monsters and other players as the cause | live, gen 149 (2026-12-24) |
| #268 | A bench for body movement (`game/bench`), and what it found put right. `node game/bench/build.mjs` makes one page that plays 275 poses, swings, falls and rises on the game's own voxel bodies, today beside an older commit, marking every voxel inside another part; `measure.mjs` prints the same as numbers. Fixed with it: joints turn as rigid pieces, so shoulders keep the voxel grid; two-handed swings are redrawn and kept off the chest (a stab is drawn back by the right hand, the left takes the grip as it drives); rising from the back no longer flails; thrown bodies cannot fold through themselves. Player and bots alike. What it left aimed low is #274 | live, generation 147 |
| #274 | Thrusts and slams aimed low, drawn clear of the body. Spear and dagger thrusts aimed down, the two-handed spear's crouched plunge, one-handed spear thrusts, crouched slams and low cuts, and two-handed slashes, sweeps, cleaves and chops aimed down have new paths, for player and bots alike; over the 79 clips it changes, the bench counts 11,668 voxels inside the body before and about 3,500 after. The spear's crouched plunge reaches 16 cm less far and lands 16 cm to the right, and comes in at 17° down, not 20°. `tools/swing-keys.mjs` finds such paths (`stroke-clear`, `retarget`). Left: the two-handed stab aimed straight down, for which no clear pose was found. Client recordings and bounds that the new paths move, not re-recorded: two-handed spear poses, shield lines and a charged spear on a round shield, the winded strike line, the blade-off fight, and three spear bounds missed by a little | live, gen 150 (2026-12-24) |
| #285 | The healer's house, lived in (tools/tower-healer.py makes tower-healer.txt; healer.js its people and talk, on the shared house.js and house_kit.py). Three floors by the canal gate: a dispensary with a wall of drawers, a still-room, a surgery, a ward of eight beds, a lying-in room, a bath, a drying loft with a balcony, rooms for the sitters, a walled garden with a sweat-house and bee logs, and an arcade where everyone mended here has left a painted hand. 18 people by day and night, 13 things to look at, pairs overheard, and two stories that change with what you say (the woman nobody can name; a page missing from the register). E at Maelis: she sews wounds shut (`stitch`), or gives you the end bed till morning (`cot`: bones knit, blood back, what is lost grows again; free). With broken legs you can still ask her, and are carried up. The outfitter's parcel lies where it did; E takes it or opens the door, whichever you face. Left: other players do not see you in the bed. Not measured: frame rate on a real GPU | live, gen 161 (2026-12-24) |
| #284 | The smithy, a house of its own. Three floors on the quay over an arcade, with the shop and its weapons on the walls, a forge hall behind with a yard, a kitchen and gallery above, bedrooms under the roof, and a cellar that is a piece of the old street with a lit furnace in its wall (tools/tower-smithy.py, about 10,000 boxes). Brannoc the smith and his household keep hours by the clock (smithy.js): hammering at the anvil with sparks and the ring of it, bellows, grinding under the arcade, supper at one table, and somebody in the cellar between one and four in the morning. Seven people to talk to, a dozen overheard pairs, things to read, and one story with three endings that change who works where the next day. The shops' people run on one engine with the inn's (house.js). Like the inn's people they cannot be hurt yet | live, generation 158 (2026-12-24) |
| #281 | The start screen's snow at dusk and dawn: its flakes were darker than the glowing sky and looked like ash; they are now always lighter than the sky behind | live, generation 155 |
| #279 | The start screen's weather. The bank streams past the Tower and boils, its shadow runs over the land and mist lies about the Tower's foot, all by the town's wind (Gale). It shows the town's weather: rain (with lightning) and snow, falling as in the game (Render's own shaders), fog and wind, kept in the browser (`clash.weather`); a new game opens in them. `?weather=rain` (snow, fog, wind, clear) and `?hour=18` preview. Kept spare at the owner's word: leaves, grass, birds, dust and light beams were tried and taken out. 60 frames a second in rain on an M4 Pro in a 1024x768 window (it draws its clouds coarser when slow). The game has no seasons, and the town's weather changes only by the ` menu | live, generation 153 |
| #277 | The start screen, dramatic. The title is a far shot of the Tower (title.js): its top in cloud, the sun or moon beside it by the town's own hour, the name and New Game in the sky on the right. The hour is kept in the browser (`clash.hour`), so a new game opens at the hour shown. Not measured: its frame rate on a real GPU | live, generation 152 |
| #276 | People in the streets. 137 more of them (street.js) on a net of ways laid over the dressed ground (street-map.js, made by tools/tower-street.py; run it again when the ground dressing moves): sellers at the stalls and on the Tower's first floor, pairs talking, pilgrims in threes, porters, water carriers, neighbours going door to door, shoppers, hawkers, lamplighters, a few by night, and six more Wardens on rounds. Those who pass are used again round the player, out of sight. At half past seven in the evening a bell strikes once and all but the Wardens stop and bow to the Tower. About 45 short talks, overheard pairs and cries (street-talk.js). They can be hurt as in #273: still at most 6 full bodies, at most 3 of them Wardens, and a shout calls Wardens within 130 m. 28 looks, each made once and shared. Left: off the hub they flee and hunt in straight lines; each page has its own people. Not measured: frame rate on a real GPU | live, generation 151 |
| #278 | How guns, throws and belt items are held. Every long gun was held like a pistol in both hands (`Gun.kindOf` asked the gun's row for `hands`, which only the weapon's row has); each gun now has its own grip, butt and fore-end (`HOLDS` in gun.js). Rifles and shotguns sit in the shoulder; sniper and machine gun are carried low and shouldered to aim; gatling gun and flamethrower stay at the hip. The muzzle flash comes from the muzzle that is drawn; rounds still leave from the eye. Hands on a gun are new 10 mm models (grips.js), and your own forearm is drawn at half the cell size. New arm poses (handling.js): a reload for each kind of gun, a grenade's pin, wind-up and throw, a javelin's, a wound wrapped, a strap done up, an arrow pulled. A one-handed item goes to the other hand by its number key, Q, or a drag on the body panel (`pass`), so the charge gun fits either. Bots hold and handle theirs the same (arms.rs). Two guns at once: a one-handed gun in each hand, each fired by its own mouse button at its own cycle (the left one's is timed by a `draws` row of its own, `gun::left_key`) with its own recoil and heat; aiming narrows the cone half as far. R reloads the emptier, then the other (`reload <body> <step> [hand]`); the bar shows both. Bots fire a pair by turns and reload both (`Gun.pick`). New Shellshock kits: outlaw (two revolvers), twins (two SMGs). Left: the duel's opponent asks for a second reload before the server's word on the first comes, and the refusal ("the gun is full") also stops a reload of yours | merged (2026-12-24) |
| #282 | The town's dead stay, and everyone near you can be hurt. A killed townsperson or Warden was taken off by the sweep for people no longer needed before `corpsesFrame` could lay it down; the dead are now left to it. Everyone within 8 m is a full body whether you are armed or not (10 m armed; shopkeepers too, but not the inn's people or the Usher), at most 11 at once, three asked for at a time. A `fighter-off` refused by the shared rate left a body the page had forgotten, and sixteen of those meant nobody new could be made: `town` and `fighter-off` have rates of their own (fighters.rs), and forgotten bodies are cleared. Not measured: the frame rate of 11 on a real GPU | live, generation 154 |
| #286 | The outfitter, a house with a life of its own (tower-outfitter.py, outfitter.js): shop, sorting, dye, button and loom rooms, gallery, kitchen, bedroom, drying deck and a room of coats. 8 named people and 11 customers with days, pairs to overhear, the parcel errand kept and a story of two endings after it. A glass that shows you and where you can change clothes, colour and trim. Shared with the other shops: house.js (the inn's engine), Talk.add, Tale.add, tools/house_kit.py, HOUSES in tower-city.mjs. Left: other players do not see its people; frame rate not measured on a real GPU | live, gen 160 (2026-12-24) |
| #292 | The Hall at the head of Hall Square, a house with a life of its own (tools/tower-hall.py makes tower-hall.txt; hall.js its people and talk, on house.js and house_kit.py). It keeps its front; inside, what was one dark room is a nave open to a painted roof, the rolls on two storeys, a waiting room with a number board, the petitions, the clerks' tea room and beds, a court, the steward's and the wax rooms, a window room over the loggia, a vault, and an older room under it. Two flights now lead down from the portico to the doors In and Out (the way in had been round by the street). 16 named people and 3 more with days, the roll of the gone-up read at dusk, 12 pairs to overhear, 35 things to look at, four stories with ten endings between them. The endings are deeds the town hears of (regard.js). Left open: what is behind the door in the old room; the rest of the unread books; leaving things in the vault. | live (2026-12-24) |
| #293 | Rooms behind the town's windows (panes.js, `PANES_GLSL` in render.js): 16,651 windows found from the plan's panes, each with a room the pane's own shader follows the eye into (no geometry): walls, beams, shelves, hangings, a table, a lamp or a hearth, curtains. People cross behind them or come and look out, their shadows fall on drawn curtains, a candle is carried through a dark house, a few cats sit on sills. Old leaded glass that takes the sky and flashes in the sun; lamps go on one by one at dusk and many out again by three. Only a town's plan (`wear … 2`) has them; `dark` panes and the skyline's farthest, coarse blocks are as they were. Left: no light from a window on the street; the frame rate on a real GPU not measured (software drawing: 2 to 3 in 100 slower, within its noise) | live, gen 164 (2026-12-24) |

Also finished, with no code change: a survey of the codebase; a check of
the client test failures on main, which found them cloud-only and not bugs
(3 pose pins hash floats that differ by CPU; about 5 timing benchmarks fail
on slower cloud machines), so they are left as they are.

Deploys: generation 30 was main at 5ddbb42 (adds PRs #16 to #23); generation 31
was main as of PR #25 (adds #24 to #28); generation 32 (2026-12-08) added
#29 to #39 (#29, #34, #37, #38 are the code; the rest are backlog only);
generation 33 (2026-12-08, about 14:40 UTC, main at 8db1107) added #40 to
#46, the arena ladder; generation 34 (2026-12-08) added the flail, slices 2 to 5; generation 35 (2026-12-08, main at 0bcdb94) added the sound pass; generation 36 (2026-12-08, about 20:35 UTC, main at 0b95a2c) added #49, the freeze fix; generation 37 (2026-12-09, main at 1f1f437) added the weather-and-light project; generation 38 (2026-12-09, main at ecfcea8) added the nine weather fix-ups from the owner's first play; generation 39 (2026-12-09, main at c713b73) added the new-game screens; generation 40 (2026-12-09, main at 3759fad) added deathmatch slice 1 (the hall); generation 41 (main at 2513f67) slice 2 (many bodies on one page); generation 42 (main at 194cae8) spikes that kill; generation 43 (main at 47852ba) slice 3 (the shared match); generation 44 (main at e61cfad) slice 5 (the match: kills, respawns, the scoreboard); generations 45 to 49 (2026-12-10, main at b47ded5, a351b6e, 52af7a5, 7c14be0, 5213b65) solid bodies and pushes, slices 1 to 5; generation 50 (main at 6d1b272 and the Dockerfile trim) slice 4 (bots on the server, node in the image, 198 MB of 200); generations 51 to 53 (2026-12-10, main at cd62e25, 41108ee, 94a3cb7) slice 6 (many corpses made cheap); generation 54 (2026-12-10, main at 09425c8) the bots' rejected lines fixed; generation 55 (2026-12-10) the deathmatch fixes after it; generation 56 (main at 897f847) a dead fighter's gear stays on its corpse; generations 57 to 61 (2026-12-10, main at d9baebe, then slices 3, 1, 4 and b9bf8ce) the performance pass, slices 2, 3, 1, 4 and 5; generation 62 (main at 060de43) rules as data, slice 1 (the motion store); generation 63 (main at e1695d4) the fixes after the performance benchmark (one grid a connect, the memo let go); generations 64 and 65 (main at bf6ca5f, 206080a) rules as data, slice 5 (the match in the durable store), with the image trimmed back under 200 MB (194 MB: fat LTO, node's corepack, type files and charset modules dropped); generation 66 (main at 5cc8afe) slice 4 (warmth by the server); generation 67 (main at 5a67cd0) slice 2 (falls by the server, one duel position line); generation 68 (main at 2dcd4b3) slice 3 (blows checked where the target was); generation 69 (main at 069be4b) slice 6 (spawn heat). Generation 69 is live now.

**Project 6, items as matter, is complete** (2026-12-08): persistence (#19),
weapon damage (#23, #26), armour (#25), the clone's armour tactics (#21)
and the true inventory, all five slices (#27, #29, #34, #37, #38: places on
the body, the quiver, the pack, weight and looting, the clone using it).
Leftovers are noted under project 6 below and in the side list; none is
being worked on.

**Project 9, the opponent and the loop, is complete** (2026-12-08):
designed (#40) and all six slices built and live in generation 33 (#41 to
#46: the ring, the loop with gates and the bell, the terminal,
temperament and openings, mercy, lasting marks and the run report).
Leftovers are under project 9 below; none is being worked on.

**Project 2, weapon variety, is built** (batch 1, batch 2 in #3, all
ported into the weapon lab in #2, and the flail, slices 1 to 5). Flail
slices 2 to 5 were merged to main and deployed as generation 34
(2026-12-08), not yet played.

**Not finished:**

**Project 1, sound, has had its full pass** (2026-12-08, generation 35):
designed and approved (`docs/superpowers/specs/2026-12-08-sound-pass-design.md`),
six slices built on `claude/sound-pass` and merged at once (the owner's
call): the groundwork (held sounds, priorities, an echo and a bed per
place, the interface layer with its own volume, open materials and
speakers), ranged, melee and weapons, bodies and voices (a voice per kind,
the woman's own), the place (water, ice, fire, mechanisms, breaking), the
ladder, the interface and a sweep. The audit
(`docs/backlog/2026-12-08-sound-audit.md`) ends at 169 of 173 events
sounded, 4 silent with a reason. Minimal tests by the owner's rule; every
level is a first guess, to be judged by ear in play.

**Weather and light is built** (2026-12-09, generation 37): designed and
approved (`docs/superpowers/specs/2026-12-08-weather-design.md`), thirteen
slices built on `claude/weather` and merged at once (the owner's call):
light first (L1 sky, sun, moon and time of day with shadow cascades; L2
flames cast light and shadows, ring sconce torches at night; L3 light
through the air: shafts, halos, fire in its own smoke; L4 darkness and
sight as one rule for the view and the clone), then the weather (1 a 20 mm
grid of voxel water with drainage grates, made fast in a Web Worker; 2
rain; 3 snow that piles in voxels and takes prints, body shapes and
craters; 4 wind with blown debris and drifts; 5 fog with drifting banks;
6 cold as a body state; 7 blood, oil and other liquids on the grid; 8 the
clone reads the weather; 9 each run draws a weather and starting hour that
last all its fights, about an hour passing per bout). Each slice's "As
built" note in the design lists what was cut. Minimal tests by the owner's
rule; nothing played by keys yet.

**Weather fix-ups** (2026-12-09, generation 38), the nine the owner found in
play, notes in section 15 of the weather design: blood stains snow and a
corpse no longer melts a tract; soft flame shadows; snow settles on still
bodies, items and the view; fine 20 mm snow shading near the eye; every
torch lights its wall from anywhere (32 flames, darkness judged by light
all round); breath as faint mist; voxel flames; melee blows on walls and
floors heard and marked, grazing blows glance; the ring's floor steps down
three 50 mm terraces to a middle where hard rain pools.

**The deathmatch is built** (2026-12-09 to 12-10, generations 40 to 54):
designed and approved (`docs/superpowers/specs/2026-12-09-deathmatch-design.md`),
six slices: the hall (a new place with a spiked moat), many bodies on one
page, the shared match on the server (`/?dm`, D on the title), bots that fill
it to six and run in a node helper beside the server, the match itself
(kills credited, respawns, the scoreboard on I), and many corpses made cheap
(still pieces frozen and batched; 60 fps measured with six fighting and 50
corpses, day and night snow, 1024x768, one Mac). Then the bots' rejected
lines were fixed (generation 54). Not yet played by the owner.

**Spikes that kill** (generation 42, `docs/superpowers/specs/2026-12-09-spikes-design.md`):
1.8 m moat spikes that go through any armour; about 78 % of landings die at
once.

**Solid bodies and pushes** (generations 45 to 49,
`docs/superpowers/specs/2026-12-09-bodies-and-pushes-design.md`): every body
solid to every other and pushed by heft; every blow pushes; whatever meets
first (haft, flat, forearm) lands; balance and knockdowns; the minds push
toward edges on purpose. Not yet played by the owner.

**The performance pass** (2026-12-10, generations 57 to 61 and 63,
`docs/superpowers/specs/2026-12-10-performance-pass-design.md`): bots without
a screen, colour on the graphics card, each update built once per store,
items found by holder (a deathmatch death went from about 440 ms of server
work to about 5 ms), and wounds that rebuild only what they touch. Measured
before and after (hall, six fighters, 50 corpses, night snow): server CPU
7.5 % to 4.8 %, laying 50 corpses 29 s to 5.2 s, the bots' helper 67 % to
52 % CPU and about 800 to 490 MB. The owner stopped it after slice 5 ("Stop
here"): slice 6 (a strike reads only the parts it can reach) is kept on
`claude/perf-6`, identical but no faster; slice 7 (a body as a template plus
its changes) was not built. After the benchmark (generation 63): the whole
grid was sent twice on every connect and could feed on itself; now once. The
mesh memo held 216 MB for 56 bodies; a body unbuilt for 10 s now lets it go
(92 MB). The extra dropped frames the benchmark showed are not proven fixed.

**Rules as data** (2026-12-10, generations 62 to 69,
`docs/superpowers/specs/2026-12-10-rules-as-data-design.md`): more of the game
held and judged by Fold3, so it is the game's data infrastructure, not only
its save file. Two stores per place: the durable store, and an in-memory
Fold3 database (the motion store) with every body's last 500 ms of poses,
`latest`, and spawn `heat`. Six slices: (1) the motion store; (5) the match
in the durable store (deaths, seats, players, the match clock; kills,
deaths, lives and the scoreboard as views; a server restart carries the
match on; format 99); (4) the server judges warmth (pages stop sending
`warm`); (2) the server judges falls and the moat (pages stop sending `fall`
for a walking body); (3) a deathmatch blow is checked where the target was
when the striker saw it (rewound by the striker's ping, at most 250 ms; the
duel unchanged); (6) spawn heat. Every slice held the design's speed gates
(no added move delay, strike to reply unchanged, server CPU not worse beyond
noise). Changes the owner should judge: rain now soaks the bots too; a body
dropped in from 4 m at spawn no longer takes fall damage; a blow 1 m beside
the target, once taken, is now refused. Not played by the owner.

**Faster networking** (2026-12-14, measured on a local server, five bots and a
silent page): the whole 14 KB `tuning` frame went to every page at every
commit to `tuning` (each body's figures live there), about 1.4 a second, a
third of the stream; now only changed knobs go. Binary frames (poses,
voxels, items) are compressed like long text (a joining page's voxels 380
to about 135 KB). Poses go out at 60 Hz, only the new ones (a pose waits
here at most 16 ms, not 33); pages report on a steady 30 Hz schedule (a 60 Hz
screen sometimes gave 20); others are drawn as little behind as their
poses' unevenness lets (`dm.interp_min_ms`, 45 then 70 after the owner's first play, up to `dm.interp_ms` 100;
about 53 ms on a steady route, was always 100). `game.js` is sent without
its comment-only lines (1.14 MB to 0.69 MB gzipped, token for token the
same). A page's steady stream in a fight: about 21 to 10 KB/s. To judge in
play: whether others look more current and still smooth. After the owner's first play ("nearly unplayable", 2026-12-15): the bots
moved only about 18 times a second, unevenly (their helper waited 33 ms after
each frame's work), now on a fixed 50 ms schedule (`BOTS_FRAME_MS`); a late
pose glides on its last step up to 80 ms instead of freezing; the floor is 70.
On one core locally the helper is most of the CPU (about 35 to 40 % of a
core, the server 6 to 11 %, rain about 3 % of that); the live box's size is
the lever left. Measured live after that (2026-12-15, Shellshock): the bots' helper ran
6 to 8 frames a second at about 150 ms of CPU a frame (budget 50), so bots
moved 8 times a second with gaps up to 1.6 s; the network was fine. Two hot
spots cut (arrow draw slots rebuilt per arrow; armour weight walked voxel by
voxel several times a frame): about 16 % less helper CPU on a recorded match
replayed. New knob `dm.bots` (5): the most bots a match fills with.
After the owner's next play ("attacks never connect", looks reshuffling,
2026-12-15): on the busy live box the server fell seconds behind on the bots'
one socket (five bodies' poses plus their strikes and shots), so a player's
blow was checked against where a bot was seconds before ("was not there");
now a backlog keeps only each body's newest pose (locally, two busy cores:
bots' poses late p99 about 2.5 s down to about 130 ms). Shots and reloads are
judged by when their line came, a shot up to a third of its cycle (at most 40
ms) early is let by (refused shots made later hits "not in flight"), and a page
joining the match lands only its own body's rounds, not everyone's. A body's
look without a chosen one is drawn from its id and form only (its figures
change as it grows, and the look with them). Still seen: the bots' pages send
`meets` for rounds already lodged or landed (refused, harmless), and many sword
contacts are refused as "flinched" or "armour turned it" (rules, not lag).
Shellshock hits still landed seconds late (owner, 2026-12-16): live, the
server answered about one hit every 340 ms, slower than a rifle fires, so
damage and deaths queued. The bots' helpers (two since #64) had the same
priority as the server on a two-core box; now they run at a lower one
(`BOTS_NICE`, 10). Locally, everything on one core: a hit judged in about 10
ms (was 42), its worst wait 1.6 ms (was 230), a shot's worst wait 12 ms (was
1.3 s), the bots 8 % fewer frames. Compared with Blocks (the owner's earlier
shooter): there the server flies the bullets and keeps plain health in one
33 ms loop, its bots run in the server, and a page shows a likely hit at
once. Left to port, by worth: bullet damage shown at once on the shooter's
page (armour chips, wound, flinch; death still the server's); the bots in the
server (#61's last slice); rounds flown by the server in one loop.
Bullet damage at once (#71): a round of the page's own that meets a body
shows its likely damage at contact, as a clicked swing's cut already did. The
struck body flinches; on power armour's ceramic the disc the server shatters
(`armour.shatter_mm` round the shell cell nearest the round's line) is hidden
and its chips and sparks burst off; in bare flesh the channel it bores (the
server's round_cavity walk: drag by tissue, a hollow point's more, spent at
`force.fast_mm_s`) is hidden and blood sprays from the entry and the exit. It
is only hidden from the meshes: the shot's reply and the server's changes
settle it (what it did not take shows again), or 1.5 s with neither. Not
predicted: the wound under armour, the cavity's crushed ring, cracks.

**Shared Rust core** (2026-12-16, in progress; design:
`docs/superpowers/specs/2026-12-16-rust-core-design.md`): the fighter's code
moved, a part at a time, into one Rust crate (`crates/core`) that the page and
the bots' host run as WebAssembly (`game/client/core.wasm`, built by
`tools/build-core.sh`), so the player, the clone and the bots run the same
code; once the whole bot is there the server runs its bots natively, with no
node helper. Slice 1: the clone's map and ways over the place (Nav: its map,
the way, the reachable places, the straight walk) and the place's queries
under them. Bit for bit what the JS did (a recorded match replayed sends the
same lines; the map, every way, spot and straight walk the same on all three
places); the map builds about 2.7 times faster (the arena 1.3 s to 0.5 s);
the bots' CPU is the same within noise (the way-finding was about 5 % of it).
Slice 2: the walker's step (the clone's, the extras' and the bots' feet, with
water, ice, snow, gusts and shoves), the same lines sent again. Slice 3:
posing (the gait's walker and the standing pose: walk, air, dash, lame, down,
look, breath, shiver, limp, crouch), bit for bit and about 3 times faster;
postures stay in motion.js for now. Slice 4, first part: a blade's or a
missile's first touch on the bodies (34 million calls in a recorded Shellshock
match, every one the same); the bots' CPU in Shellshock down about 12 %.
Second part: a missile's flight with its touches in one call into the core,
and no tracer trails kept headless. Third part: a weapon meeting the held
weapons. With slices 1 to 4 the bots' CPU is about 13 % lower in Shellshock.
Slice 5 (the mind), in parts: the helpless clone's cowering and pleading;
the page's records crossing into the core (`crates/core/src/val.rs`: a
decision or a view with JavaScript's own rules, page objects kept across
calls when the core holds them); the weather mind; the senses (sight,
memory, hearing: their memory now the core's); the plain mind; the clone's
guard (Ward: reading a swing, stepping out, guarding, parrying, striking
first, feints); its pace (wind, dash, duck, run); its wrapping of its
wounds; the bow (aimed by the arc, drawn, loosed, arrows fetched); the gun (bursts,
reloads); throwing (the wind-up, the throw, drawing after); each also
checked by whole simulated duels. Each exact
over its random calls and the same lines sent on both recorded matches.
Each layer crossing into the core on its own costs a little: with six such
layers the bots' CPU is about 6 % above the JavaScript's in melee (within
noise in Shellshock) until the whole mind crosses once a frame; the big drop
is the server running its bots, slice 6. Gear (the clone's weapon
choice at the rack, its shield and two hands) is the core's too, over
Blade's reading of armour and cover (`crates/core/src/gear.rs`,
`blade.rs`), exact over 24,000 random decisions; and so is Blade, where
it strikes and with what blow (exact over 41,600 random calls); and so are
its feet (Feet: the measure, circling, stepping in, re-arming, being hurt,
fleeing, cowering and pleading, `crates/core/src/feet.rs`), exact over
46,000 random decisions; and so is its sense of edges (Brink: driving you
to a drop, keeping its own back from one, `crates/core/src/brink.rs`, over
the core's mirror of the place), exact over 15,900 random checks on the
arena and the hall; and so is the clone at its armour stand (Dress: the
choice by your weapon, the trip, going back mid-fight,
`crates/core/src/dress.rs`), exact over 42,000 random decisions; and so
are its hazards (Hazard: saving itself from water, fire, smoke, ice and
moving parts, waiting out of danger, cutting a rope or pulling a lever
over you, `crates/core/src/hazard.rs`, the page answering what the water,
fire and parts are doing now), exact over 126,000 random checks and
14,000 walked frames. And the clone's whole mind now crosses to the core
once a frame (slice 5r, `Core.think`: every layer from its feet to its
hazards one after another in Rust, the page gathering each layer's
arguments first and acting on the answers after), the same lines sent as
before. Guard stays the page's: it is the body's guard key and its
pacing on the wire, which the server's own bots will not need. Slice 5 is
done: the view (what the page gathers for the mind each frame, Bout.view's
record) stays the page's by design, the boundary the server fills from its
own state in slice 6 (its fields are listed in the design). Next, slice 6:
the bots in the server, natively (a project of its own: the server builds
each bot's view, runs `Core.think`'s chain, and moves, poses and swings the
bot as the page does now; the server's water, fire and parts answer
Hazard's `World`). Under them, the swing's posing (attack.js's arm through
every style's swing, where the weapon is, the swing's path and the clone's
trial of a blow, `crates/core/src/attack.rs`, its tables written from
attack.js by `tools/core-attack-data.mjs`): bit for bit over tens of
thousands of random swings, and the clone's trial of a blow now the core's.

**The yard, worn: column capitals and weeds** (2026-12-17, Ed's ask from the
"The yard, worn" viewer): capitals after the Corinthian (astragal, two rows of
acanthus, corner volutes, a concave abacus with a flower) and Attic bases on
all 95 of the yard's columns (99 capitals: the keep's tall pillars get two),
and 155 small voxel weed tufts at the feet of columns, towers, cover and
stairs. Generated by `tools/yard/columns.py` into `game/models/yard-columns.txt`,
which place.rs runs on after yard.txt; that file also holds the yard decor's
shared materials. New plan line `soft <material>`: blocks drawn but not in the
way (left out of the column index in place.rs, place.js and the bots' port),
so weeds, moss and ivy don't trip bodies or stop shots. 13.6k blocks, 78k faces
(the share in project memory yard-budget.md: 14k). To judge in play.

**The yard, worn: carved stair treads and stone tops** (2026-12-17, from the
same viewer; Ed's chosen stair wear 97, broken tops 37): the viewer's
treads.js and caps.js ported as `game/client/tools/yard-wear.mjs`, which
carves into `yard.txt` itself (the server, page and bots read the same boxes;
digests agree). Leaner than the viewer (~55k boxes there, 11k blocks here):
dips stepped every 100 mm along a tread, no pocks, tops carved only round
their lip (the seams between stones are the wear-paint thread's), carved
pieces of `concrete-worn` (no joints, no per-block shade), all cut 0. The
coping is 320 mm deep so the box's own top under it is no second place on the
bots' map. Open: the keep's 0.9-1.1 m oldstone stairs stay sharp (bots need
the room); rubble (`heap`, `fallen`) is not chipped. To judge in play.

**The yard, worn: the sunk garden** (2026-12-17, Ed's idea in the "Make the
Shellshock yard haunting" thread: a floor under the court, opened to the light
by a big hole, overgrown and verdant): a pillared basement 5.6 m under the deck
under the court's west half (x -10.5..-2.5, z 12.5..23.5 m), reached by a 1.6 m
stair down its west wall or by the 5.25 m drop through a ragged hole with a
broken iron railing. A tree grows from its floor up through the hole; grass,
ferns, moss and ivy (soft), a kerbed pool, a headless saint sinking at the
stair's foot. Its own file `game/models/yard-garden.txt`, run after
yard-columns.txt; a `catch sunk-garden` line in yard.txt sends its rain to its
pool. 7.0k blocks, 34k faces (share 10k). The bots' map finds the stair both
ways. Open: how the 5.25 m drop hurts and whether bots wander down; to judge in play.

Nothing else is in progress. To judge in play first: rules as data (generations 62 to 69); the deathmatch, spikes and pushes (generations 40 to 54); weather and light
(generation 37), the sound pass (generation 35) and the flail (generation 34).
A full spin into a bare chest does little on the bench (force 586, no
flesh reached; a heavy two-handed mace swing is about 1047), so the spun
blow may need to hit harder; the owner chose to judge it in play.

Finished threads with nothing left open: the arena ladder (design #40,
slices #41 to #46, deployed as generation 33), persistence, inventory and gear
(#19, #27 to #38), the rest of ranged (knives and
javelins, PR #22), ranged grips and aiming (#20), the clone's armour
tactics (#21), weapon damage (#23, #26), the armour system (#25), flail
slice 1 (#15), the first-person view (#13) and the weapon lab (#2). Their
leftovers are in the side list.

---

## Principles agreed in this pass

- **The arena is a sandbox, in the spirit of Garry's Mod.** It exists to find
  out how things behave under the game's physics. Any weapon or creature is
  welcome there if it teaches something.
- **The eventual game stays mostly hand to hand:** physical, roughly classical
  or ancient melee weapons. Firearms are an experiment and an Easter egg, not
  the direction.
- **Physical, not abstract.** A system should be something in the voxel body or
  the item, which a weapon can reach, before it is a number on top.
- **Anatomy is data per creature.** Artery layout, bone size and density, mass
  and stats can differ by body. A giant is not a scaled human.
- **The player and the clone are 1:1.** Owner (2026-12-05): "let's try to
  keep all player capabilities and enemy capabilities 1:1 moving forward".
  Every capability the player gets, the clone gets, by the same code.
- **Stats before creatures.** New bodies are a body plus a stat and material
  profile, so the stats project comes first.

---

## The projects

| # | Project | Needs first | State |
|---|---|---|---|
| 1 | Sound | nothing | built and merged 2026-11-18 (blows, voices, screams); the full sound pass over everything since designed, built, merged and deployed 2026-12-08 (generation 35, `docs/superpowers/specs/2026-12-08-sound-pass-design.md`), not yet played; **built** |
| 2 | Weapon variety | nothing | first batch of nine built 2026-11-18; batch 2 (épée, ice pick, pickaxe, glaive, colossal sword) built and merged 2026-12-07 (PR #3, format 78, generation 26), looks approved by the owner, not yet played: `docs/superpowers/specs/2026-12-07-weapons-batch-2-design.md`; the flail its own project, designed and approved 2026-12-08 (PR #8, `docs/superpowers/specs/2026-12-08-flail-design.md`); slice 1 (the chain, seen: the flail and the chain morning star in the backtick menu, the head hanging and swinging on a simulated chain) built, merged and deployed 2026-12-08 (PR #15, generation 29), no head blows yet; flail slices 2 to 5 (swinging and spinning; the head's blows; the wrap; the lab) built, merged and deployed 2026-12-08 (generation 34), not yet played; **built** |
| 3 | The force model | nothing | built and merged 2026-11-19, five slices; follow-ups listed in its section |
| 4 | Stats | the force model | built and merged 2026-11-20, four slices (builds, choosing a body, growth through use, regrowth with scars): `docs/superpowers/specs/2026-11-19-stats-design.md`; leftovers in the side list |
| 5 | Blood, pain and the insides | better after stats | built and merged 2026-11-23, four slices (blood and the clock, bandages, pain and adrenaline, the organs): `docs/superpowers/specs/2026-11-21-blood-pain-insides-design.md`; leftovers in the side list |
| 6 | Items as matter | the force model | 6a-6c built and merged 2026-11-25, five slices (weapons as voxel objects; weapon damage; stone and obsidian; armour suits; the clone reads armour) and the spear through plate: `docs/superpowers/specs/2026-11-23-items-as-matter-design.md`; 6d (the armour stand) built and merged 2026-12-03, three slices: `docs/superpowers/specs/2026-12-01-armour-stand-design.md`; leftovers in the side list; persistence built (PR #19, generation 30); weapon damage finished (PRs #23, #26) and armour finished (PR #25), generation 31; the true inventory designed and approved 2026-12-08 (`docs/superpowers/specs/2026-12-08-inventory-and-gear-design.md`), all five slices merged (PR #27, generation 31; PRs #29, #34, #37, #38, not yet deployed); **complete** 2026-12-08, leftovers in its section and the side list (the weapon lab moved out to project 13) |
| 7 | Ranged | weapon variety; blood for lodged items | part 1, the bow, built and merged 2026-12-05, five slices (the bow; the draw seen; armour and shields, with plate through square on and head shots by the arrow's track; lodged arrows, pulled with E and torn; the clone shoots, closes, dresses and pulls): `docs/superpowers/specs/2026-12-03-ranged-bow-design.md`; leftovers in the side list; throwing (part 2), three slices (you throw; the clone throws, dodges and fetches; the bow thrown, its arrows kept), built and merged 2026-12-06 and deployed (generation 13): `docs/superpowers/specs/2026-12-05-throwing-design.md`; part 3 (`docs/superpowers/specs/2026-12-07-ranged-part-3-design.md`): firearms built and merged 2026-12-07/08 (pistol PR #1 and its fix PR #4; realistic rounds, hollow points and heavy blood PR #5; holes, ricochets, planks and bone fragments PR #6; revolver and rifle PR #7; the clone with guns PR #9; deployed generations 26 and 27) and the longbow (PR #10, generation 28) and the crossbow (PR #16, format 84) and throwing knives and javelins on the rack (PR #22, format 85), all deployed in generation 30 with ranged grips, a crosshair and F to aim (PR #20); **ranged is complete**; leftovers (knife strap, javelin carrier, bolts) in the side list |
| 8 | Creatures | stats; blood for undead | designed and approved 2026-12-07 (`docs/superpowers/specs/2026-12-07-creatures-design.md`): the woman (choosable, in the draw), the orc (hide, muscle, grit), the undead (ended only by brain or head, oozing dark), the skeleton (the humans' shared bones, a chest core, signal through bone), the automaton (a smooth metal doll in a flush bolted shell that knocks and pries off; oil, jams; owner's look change after slice 5); the spawn mix (human 50, orc 26, the rest 8 each) and the mind by kind; the opponent only (the woman excepted); slice 1 deployed and played, slices 2 to 5 and the doll built, merged and deployed 2026-12-07 (generation 23), not yet played as a whole; mobs set aside until there is a real level (owner, 2026-12-07; side list) |
| 9 | The opponent and the loop | stats and pain | designed and approved 2026-12-08 (`docs/superpowers/specs/2026-12-08-ladder-design.md`): the ring (the old 24 m square inside a walled ring cut into two staging halves with gates) becomes the default place, the field on ice; the ladder (start slight, bout, reprieve in your half, a bell, a stronger opponent each rung, no end); the terminal for points per win; dynamic temperament and openings; mercy with spared opponents returning; lasting marks and best runs; six slices; slice 1 (the ring as the default place, the slight start, PR #41) slice 2 (the loop: gates, the bell, the rung's opponent, PR #42) slice 3 (the terminal and points per win, PR #43), slice 4 (temperament and openings, PR #44), slice 5 (mercy, PR #45) and slice 6 (lasting marks and the run report, PR #46) built 2026-12-08; **complete**, deployed in generation 33 (2026-12-08), not yet played by the owner; leftovers in its section |
| 10 | The arena | nothing | designed and approved 2026-12-06 (`docs/superpowers/specs/2026-12-06-arena-design.md`): one hand-built 64 m field with a ruin at the middle, heights and falls, everything as matter weapons meet; five slices (the place, walked; falls; the clone on the place; weapons meet matter; pieces fall); all five slices built and merged 2026-12-06 (the place walked; falls; the clone's map and way on it; weapons meet matter; pieces fall); deployed; moving surfaces later; part 2, hazards and the living place (water, ice, fire, mechanisms, the grown ruin), designed and approved 2026-12-06 (`docs/superpowers/specs/2026-12-06-hazards-design.md`); all five slices built (the place grows, with spikes, ice and hung things; water and ice; fire; mechanisms; the clone and the sim), merged and deployed 2026-12-06, not yet played by the owner |
| 11 | Readout and bodies on the ground | nothing | designed and approved 2026-12-06 (`docs/superpowers/specs/2026-12-06-readout-and-bodies-design.md`): ragdolls for the dead and the living; down, rolling, crawling, rising and lying at will; blood in the world (running, drying, tracks, water tinted and washing); two logs and the after-fight report; the TAB paper doll; five slices built (ragdolls; down and up; blood in the world; the logs and the report; the TAB paper doll), merged and deployed 2026-12-07, not yet played by the owner |
| 12 | Fix-ups | nothing | designed and approved 2026-12-07 (`docs/superpowers/specs/2026-12-07-fixups-design.md`): every recorded fix-up checked and settled; five slices (small fixes: the charge held over a spawn, the camera's sink, the clone's varied pick, its 2.8 m/s walk; blows: the stomp as the foot's own, armoured like a charged morning star, the spear driving down, a blow after a shove, mace heads drawn smaller; guards read by what they turn; ribs and the skull break; steps back and across), merged and deployed 2026-12-07, not yet played; the dagger and gloves against a mover left as they are (owner) |
| 13 | The weapon lab | items as matter (6a) | **done**: built, merged and deployed 2026-12-07 (PR #2, save format 82, generation 27), five slices: voxel matter, the `/lab` page, templates, the test bench, and the port (the 20 melee weapons are now weapon files in `game/models/weapons/`): `docs/superpowers/specs/2026-12-07-weapon-lab-design.md`; the format: `docs/weapon-format.md`; not yet played; leftovers below |

The order of the table is a suggestion, not a decision.

### 1. Sound

The game is nearly silent (a clash ring only). Pulled forward because it
improves the game with no change to any mechanic.

- **First:** sounds synthesised in the browser (Web Audio): footfalls; impacts
  that vary by surface, weapon, weight and momentum; blade on armour, cloth, or
  a bloody stump; death sounds by cause.
- **Later:** richer, stranger, more intentional sound design to replace the
  synthesised stand-ins.
- **Voice, once pain exists (project 5):** laboured breathing, yelps, screams,
  scaled to the body's pain.
- **A sound pass over everything built since (owner, 2026-12-07):** "a lot
  of the new weapons/systems we've implemented don't have an associated
  sound - like drawing a bow and loosing it, or arrows hitting surfaces, and
  so on, all need associated sound design/sound events." Gaps already noted
  in the side list: throwing (no sounds), falling onto a body (no landing
  sound), water (no splash), fire (no fire sound). Others likely (guesses,
  not checked): the bow's draw, loose and string; arrows and thrown things
  in flight and striking walls, floors, wood, shields and plate; the
  hazards' mechanisms (gates, ropes, falling pieces); ragdolls and bodies
  landing; the pry and plate knocked off; the automaton; ribs and the
  skull breaking; the pistol checked against what it already has. First
  step: list every event the game has against the sounds it plays.
- **Done 2026-12-08** (generation 35): the audit
  (`docs/backlog/2026-12-08-sound-audit.md`, 173 events) and the pass
  (`specs/2026-12-08-sound-pass-design.md`, six slices, each with an "As
  built" note). Left: tuning every level by ear in play; the 4 events left
  silent by choice (a pack sinking, bleeding after the run, blood in the
  eyes, a crosshair hit tick); recorded or designed samples, the later
  pass; music. The clone now hears every new world sound (bows drawing,
  reloads, the bell): how it reacts is to be judged in play.

Absorbs: FEEDBACK 2026-11-15 idea 3.

### 2. Weapon variety

New weapons on the rack. Most need no change to the physics.

**Built 2026-11-18 (first batch):** scimitar, falchion, machete, katana,
rapier, Zweihänder, executioner's sword, sledgehammer and axe, on a second row
beside each rack (save format 46), each drawn as itself. The owner played them
and judged the look and feel right. The clone ignores the second row.

Left for later, by the owner's agreement:

- **Sharpness.** There is no value for how keen an edge is; a slicer is only
  lighter with a thinner edge. Waits for the force model (3) and items as
  matter (6).
- **The great weapons' own swings.** They use the sword's two-handed swings,
  never made for a 1.6 m reach. All attack numbers are starting points.
- **Drawn against hit.** The looks are drawing only: a blow lands along the
  straight centre line, so a curved tip or an axe's beard is drawn a little
  off where it hits. Waits for items as matter (6).
- **Batch 2, built 2026-12-07:** épée, ice pick, pickaxe, glaive and the
  colossal sword, on a third row past the bow (save format 78), with two
  rule changes: a short point (the ice pick) is a dagger's shape, and a
  pick head drives its point on the swing. Merged 2026-12-07; the owner
  judged the looks good, not yet played. Left: the flail, its own project
  (owner, 2026-12-07); the clone choosing the new weapons; the duel
  simulator's rows for them. (Ported into the weapon lab's format
  2026-12-08, project 13.)

| Group | Weapons | Needs |
|---|---|---|
| Blades that slice | scimitar, falchion, machete, katana | today's physics |
| Thrusters | rapier, épée, ice pick (very short, extreme penetration) | today's physics |
| Great weapons | Zweihänder, executioner's sword (square tip, no thrust), glaive | today's physics |
| Crushers and pickers | sledgehammer, pickaxe (extreme piercing), axe | today's physics; the axe's "cleave in two" needs the force model |
| Absurdly huge | a colossal sword, in the style of Berserk | the force model |
| Swinging mass | flail; a morning star on a chain | its own small project: a simulated weight on a chain, spun up for momentum |
| Material weapon | a rough-hewn obsidian blade | items as matter: very sharp, chips and shatters |

- **Slicers as a class (owner):** lighter weapons with more slicing power that
  do poorly against guards and shields but cut through material very well.
  Expected to be data (a light weapon already loses clashes; a sharper edge
  value), not new physics. Not yet checked against the code.
- The flail is the one entry that is not cheap.
- The flail, slices 2 to 5 (2026-12-08, merged and deployed as generation 34; the design's
  section 10 has what was built): hold to spin the head up, release to
  throw it, the thrust jabs the haft; the head strikes by its own mass and
  speed, the server holding it to the fastest the arm can whirl the whole
  flail (about 17 m/s for the default body) and refusing a stretched or
  loose chain; it can strike its own wielder; the chain wraps a blade or a
  shield's rim and the head lands behind, a blade cannot parry the head, a
  shield can; the head meets the place's matter as itself; the `flail`
  template, the chain drawn and read out, and `test ... spun` in the lab.
  Knobs `flail.spin_mm`, `spin_push`, `pull`, `slack_mm`, `link_mm`,
  `wrap_cost_pm`, `wrap_load_pm`.
- Left after the flail: a full spin may hit too softly (above); the spin
  is helped by a push standing in for the whole arm, to judge by eye; at
  close range the keyed swing's haft blow can land beside the head's; the
  head's ball is not kept out of weapons and shields in the browser; a
  full wrap round a thin post stays wound until the chain goes slack; the
  lab page cannot edit the head's voxels; none of it seen in real play
  (the builders' browser ran at about one frame a second). Later, by the
  design: the war flail, tangling and yanking a weapon away, the clone
  using a flail, the three-chain flail, flails on the racks.

Absorbs: the axe (3D design), the colossal weapon, rapiers and glaives (armour
design conversation).

### 3. The force model

One physical momentum for every blow, from the weapon's weight, the swing's
speed, the attacker's mass and strength, and falling. Today a blow's force is an
authored number that ignores weight.

- Owner: "both the material/weight and the actual actor's strength + movement +
  momentum should factor into clashes, and fighting in general." The test case:
  "an overhead axe swing, maximally charged, done from a leap or ground above
  an opponent, could literally cleave the opponent in two".
- Brings a leap attack or blows from higher ground.
- Heavier weapons and shields should cost more wind (unbuilt from 3D).
- Re-records the pinned sword strikes, with the owner's approval.
- Kept separate from stats, and built so the two intertwine: stats feed it
  strength and mass.
- **Designed 2026-11-18, approved and built:**
  `docs/superpowers/specs/2026-11-18-force-model-design.md`. A held weapon is
  always live: it trails the view by its real inertia and hurts by its real
  speed, clicked or not; every meeting of weapons counts, with guard and parry
  kept as the deliberate defence.
- **Owner on armour (2026-11-18):** the katana is superior when neither fighter
  is armoured and close to useless against armour unless the opponent is an
  unclothed monster or in plain cloth; heavy weapons become viable with armour.
  So heavy weapons are not propped up in the force model.

- **Built and merged to main 2026-11-19** in five slices (the live weapon;
  clicked swings from real mass and speed; every meeting of weapons; wind cost
  and the burden on the feet; walls and floor). Builders' reports:
  `.superpowers/sdd/2026-11-18-force-model/`. The owner played slices 1 to 4;
  slice 5 was merged before being played. Nine recorded cases (a tired charged
  spear thrust) were re-recorded on the owner's word.
- **Left open, for play to decide:**
  - The server does not know the walls; the browser cuts a swing short itself.
  - A point never stuck in the simulator; stick speed 3.5 m/s, pull 0.3 to
    1.2 s and rebound 0.2 are unplayed. A stuck clicked thrust moves with the
    body. A blade that starts inside a wall is not stopped by it.
  - Shields burden the feet at a quarter of their weight (a tenth restores the
    clone's old rate when circled, 17.3 blows a minute against 12.0).
  - The katana is only modestly fleet (run 8% and dash 16% over the
    broadsword); a sledgehammer clone cannot catch a circling player.
  - Idle weapons stop almost nothing; a brush knocks a weapon a few degrees.
  - Great weapons recover slowly (sledgehammer about 2.2 s). The morning star
    and the dagger keep their own rows.
  - The arm's strength and the other figures are plain constants; making any a
    tuning knob needs the owner's word.

Absorbs: "physical blows" (3D design section 11), Dwarf Fortress proposal 5,
the force half of the strength and size stats.

### 4. Stats

One complete project: a set of parameters applied to a body's materials, mass
and timing, with a stub showing where each other system latches on. It is the
tool for making different characters and opponents.

- **Stats named:** strength, speed or agility, dexterity, constitution,
  endurance (owner); size or mass, grit, reflexes, balance, perception, weapon
  familiarity, clotting (suggested).
- **Derived from the body where possible:** strength is muscle, endurance is
  lung size, constitution is tissue toughness and blood volume. Reaction time,
  speed and blocking should follow from physical properties where they can;
  plain numbers where that is easier.
- **Owner's rulings (2026-11-17):** every source at once (creature baseline,
  chosen build, spawn variance, growth in play); "Mostly invisible… A TAB menu
  that shows them is acceptable. No bars"; "Yes to the extreme" (a strong
  enough fighter cleaves armour or a body with a light attack); all stats in
  one pass.
- **Where each plugs in:** strength and size into the force model; constitution
  and clotting into blood; endurance into wind; grit into pain; reflexes and
  balance into the guard and parry; perception into the eyes and the clone's
  senses.

- **The force model is built to receive them (2026-11-18).** A weapon's feel
  there is computed, never authored: the arm pushes with a limited strength
  against the weapon's real resistance to turning. So strength is the size of
  that push and of the legs' drive, mass is the body's share behind a thrust
  and its resistance to being knocked back, and endurance is how long the push
  stays strong. A stronger body handles every weapon faster with no
  per-weapon work, and the "extreme" ruling falls out of the same equation.
  Until stats exist both fighters share one strength figure. Design:
  `docs/superpowers/specs/2026-11-18-force-model-design.md`.

Absorbs: FEEDBACK 2026-11-17 "stats that change the physics".

### 5. Blood, pain and the insides

The approved bleeding design is to be **revised before it is built**, leaning on
the Dwarf Fortress model (owner, 2026-11-17).

- **Blood by tissue, with real arteries.** Each tissue bleeds at its own rate,
  and simplified artery voxels run through the body where a weapon can reach
  them. The design's bleed times by place (graze none, limb 5 min, stump or
  artery 1 min, neck 30 s, heart 15 s) stay as the feel to aim for.
  Real artery voxels change every body, so the pinned strikes are re-recorded
  with the owner's approval.
- **Kept from the approved design:** one blood pool per body; stages fine,
  woozy, passed out, dead, shown by the body and never a meter; three bandage
  rolls on a belt as physical items; a heart thrust is no longer instant.
- **Pain, as one shared signal per body,** raised by wounds. Its readers:
  - stagger: the parry's recoil, also triggered by a hard hit or a blade biting
    bone (stagger was in the original design and never built);
  - the desperate clone: cowering and pleading driven by pain;
  - voice (project 1);
  - grit (project 4) sets how much it takes.
- **More organs,** each with its own effect: liver, spleen, stomach,
  intestines; retching; suffocation from a high spinal cut or both lungs.
- **Light healing.** Owner: "a very light healing mechanic is a small gift in
  an otherwise brutal game". Designed so far only as blood returning once every
  wound is closed. Fire and cauterising are undesigned.
- The existing plan for bleeding build 1 is stale (its keys are taken; it
  predates wind, the respawn and finishing blows) and is replaced by the
  revision.

Absorbs: `specs/2026-11-15-bleeding-and-bandages-design.md`; Dwarf Fortress
proposals 1, 2 and 3; FEEDBACK 2026-11-15 idea 6.

- **Cords (2026-12-17, from the DF homage review; built, not yet played).**
  Tendons in the lower forearm at the wrist, behind the knee (hamstring) and
  in the heel (they stand for the joints' ligaments: at 20 mm a joint has no
  room beside its bone). Cut past `TENDON_KEEP_PM` (650) of one and that
  hand can't grip or that leg can't bear weight, though the limb moves and
  nothing comes off. A feeling nerve runs beside each limb's nerve (owner
  chose its own strand): cut half of a part's and that part and everything
  below it is numb, no pain from blows or ache from wounds there. TAB shows
  "wrist tendons cut", "hamstring cut", "numb". Open: bots don't aim for
  tendons; whether numb hands should also grip worse; tune the keep shares
  and the tendon's toughness live.

### 6. Items as matter

Large, and to be dialled in precisely, not bolted on (owner). Split into parts
that each stand alone:

- **6a. Items become voxel objects.** Every weapon, shield and armour piece is
  a 20 mm voxel object with a material. No behaviour changes; every pin holds.
- **6b. Weapons take damage.** Marked, notched, bent and broken where hit;
  reach, edge, point and weight follow from what is left. Breakable wooden
  parts and shields. The obsidian blade belongs here.
- **6c. Armour suits.** Padded cloth, mail, plate; scuffed, dented, punctured,
  rarely cleaved; blunt trauma passes inward.
- **6d. The armour stand.** Built and merged 2026-12-03: a stand for each
  body holding every piece, taken piece by piece with E, instant; a piece
  comes off only when destroyed; the clone dresses for your weapon and goes
  back mid-fight. Pieces knocked off went to the side list.
- **6e. The weapon lab:** moved out to project 13 (2026-12-03).
- **Persistence.** "It should all persist". Built 2026-12-08 (PR #19):
  dropped items and weapon debris are never taken; only severed pieces
  count against `sever.max_pieces`, now 4,000; the `pieces` frame goes as
  changes (`pieces~`). Measured in the browser's code: a whole frame of
  2,000 pieces is ~700 KB and ~40 ms to read, a change ~0.4 KB. Not felt
  live yet. Left: drawing hundreds of resting pieces is not measured at a
  real frame rate; a deploy that bumps the save format still wipes the floor.
- **Inventory** beyond the bandage belt. Owner, 2026-12-08: places on the
  body (hip loops, a back strap, belt pouches, the quiver; all seen on the
  body) plus a worn pack that holds more by size and is slower to reach
  into; weight slows you. Designed and approved 2026-12-08:
  `docs/superpowers/specs/2026-12-08-inventory-and-gear-design.md`, five
  slices. Slice 1 (the places on the body) built (PR #27, format 86): the
  right hip (one-handed, up to 1 m), the back strap (anything but a bow),
  small things up to 30 cm in the belt's pouches; Q stows to the sheath,
  then the right hip, then the back, and draws in that order; `hang` and
  `unhang` lines; drawn on the body; a dead clone drops them. Left from
  slice 1: the spec's `Place::On` rename was not done (a new `Hung` place
  beside `Stowed`); a pouch thing is drawn where a roll hangs, upright; a
  blow does not meet what hangs (only the stowed item is solid); the clone
  does not use them yet (slice 5). Slice 2 (the quiver) built (PR #29,
  format 87): a quiver item (`Place::With` a bow on the rack, `Hung` spot 2
  when worn) holding 20, 10 to start; taking a bow puts its quiver on when
  you wear none; a bow thrown or dropped leaves the worn quiver on you; `gear
  <body> <loose>` puts a lying quiver on; the TAB Quiver row drags it off and
  a lying one onto the doll; 2 × 20 loose arrows lie at the racks' feet,
  fetched with E. Left from slice 2: a quiver cut through does not spill its
  arrows; a quiver held in the hand has no weight row; the browser's quiver
  model is its own (no weapon file). Slice 3 (the pack) built (PR #34,
  format 88): a `pack` item (`Hung` spot 3) holding things at
  `Place::InPack` by their voxels up to 6,000; `pack` and `unpack` lines,
  1.5 s each; two packs laid by each rack (`gear::lay_packs`, at the
  server's start and after `R`, not in the spawn itself so the tests' piece
  ids stay); the TAB Pack row. Left from slice 3: you do not walk slowly
  while reaching in; putting a lying quiver or pack on is not checked for
  reach on the server (the browser only offers what is at your feet); a
  pack cut open does not spill; packs are drawn by the browser's own model.
  Slice 4 (weight and looting) built (PR #37): `gear.burden_pm` (250)
  over everything carried off the hands, in the browser's walk (the
  clone's too) and the server's fall mass and water; things with no weapon
  row weigh a fixed guess (roll 60 g, quiver 450 g, pack 900 g); TAB lists
  weapons lying within 1.2 m and drags them into a hand, onto a place or
  into the pack. Left: a corpse's own places are not listed (a dead clone
  drops them, so they lie at its feet); no carried-weight line in TAB.
  Slice 5 (the clone) built (PR #38): before a rack take that would
  give up a one-handed weapon, the clone hangs it on its free right hip
  (once an item; the server judges the fit); its draw after a throw or
  disarm sees the hip and the back strap (`cloneDrawable`); sinking, a worn
  pack comes off and is put down before any plate; its quiver goes on with
  its bow and it fetches the racks' loose arrows by the rules already
  there. Left: the clone never puts on a pack or loots (a later call, as
  the spec says); not watched in a live fight (the cloud browser is too
  slow for the clone), so its hip use is for the owner to play.
  All five slices of the inventory design are built and merged, and
  project 6 is complete (2026-12-08); the "Left" notes above are its
  leftovers.

Absorbs: `specs/2026-11-15-armour-and-weapon-damage-design.md`; "materials
should definitely be a real physical property" (owner, 3D session).

### 7. Ranged

- **Designed:** a throw modifier that throws whatever a hand holds; four
  throwing knives; a bow with ten physical arrows; arrows and thrown items
  stick, plug the wound, hinder the part and can be pulled; the clone shoots,
  weaves and pulls arrows.
- **Added 2026-11-17:** crossbow, longbow.
- **Firearms, as an experiment:** a semi-automatic pistol, a revolver, an
  assault rifle. The interest is how very fast projectiles should be modelled
  against voxel bodies and materials, not the theme.

Built: the bow (`specs/2026-12-03-ranged-bow-design.md`, merged 2026-12-05)
and throwing (`specs/2026-12-05-throwing-design.md`, merged 2026-12-06).
Part 3 (`specs/2026-12-07-ranged-part-3-design.md`, firearms first by the
owner's call) was built slice by slice and is complete (deployed, generation 30):

- Merged 2026-12-07: the pistol and the round in a body (PR 1, 4); realistic
  penetration and hollow-point wounds, copious blood (PR 5); rounds meet the
  place: holes, chips, splinters, ricochets, rounds through planks, bone
  fragments (PR 6).
- Merged 2026-12-08: the revolver (a round at a time) and the automatic
  rifle (PR 7); the clone takes up guns and fires them in bursts, reloading
  out of reach (PR 9); the longbow (PR 10).
- Merged 2026-12-08: the crossbow, spanned, then held forever (PR 16, format 84).
- Merged 2026-12-08: throwing knives and javelins on the rack, thrown with Y
  (PR 22, format 85). The strap, the carrier and bolts are leftovers below.

Leftovers of all three parts are in the side list.

Absorbs: `specs/2026-11-15-projectile-weapons-design.md`.

### 8. Creatures

Each is a body with its own anatomy data, plus a stat and material profile.

- **Variants of the current body:** orc (green, tougher); automaton (metal
  skin, blue or white blood); a female body shape.
- **Undead:** "a humanoid that doesn't bleed out". A flag that switches off
  blood and pain; needs its own death rule.
- **Skeleton:** "the body without skin or muscle, animated by magic". Needs a
  new source for the signal that animates it (a core, flooding through bone).
- **Non-humanoids under the same physics:** flying creatures, animals, robots,
  many-legged creatures, chimeras, giants.

Absorbs: FEEDBACK 2026-11-15 ideas 9 to 11; FEEDBACK 2026-11-17 "skeletons
and undead".

Designed and built 2026-12-07 (`docs/superpowers/specs/2026-12-07-creatures-design.md`;
where it and the list above differ, the design wins): the woman, the orc, the
undead, the skeleton and the automaton, as the table says. The automaton runs
on oil (dark, not blue or white) and, after the owner's look at slice 5, is a
smooth metal doll with seams and ball joints. Non-humanoids were not part of
it and stay here. Leftovers in the side list.

### 9. The opponent and the loop

Designed 2026-12-08 (`specs/2026-12-08-ladder-design.md`, approved by the
owner; where it and the list below differ, the design wins). The
owner's loop: pick man or woman, start slight, fight a matched opponent in
the plain square, win into a reprieve in your staging half (racks, stands,
whetstone, anvil, a terminal to spend points awarded each win), ring the
bell for a stronger opponent, until you die. Every idea below is in it. A
long ring for firearms and a no-enemy practice ground are planned as their
own designs; the field and ruin are on ice.

The original list (deferred until stats and pain existed):

- **Temperament derived from stats and pain,** not a separate dial: reckless,
  cowardly, patient.
- **A run:** each kill is followed by a harder enemy, with a count.
- **Mercy:** sparing a pleading clone meaning something.
- **The clone adapting** to the armour you wear, and attacking while you heal.
- **A punching-bag menu** (armoured, blocking presets) from the original design.

**Built 2026-12-08, all six slices** (PRs #41 to #46, deployed in
generation 33; the design's per-slice notes have the detail). Left, from
those notes, none being worked on:

- Bows and guns are still on the ring's racks. The player may take them;
  the opponent no longer goes for them. The design says they leave the
  ring.
- A spared opponent waiting in its half stands frozen in the pose it had
  (it does not sit or wrap its wounds where you can see it); walking out
  it may stop to pick a weapon back up; `R` clears the waiting rows.
- Blood on your weapons is kept in the browser (`localStorage`, per
  arena), not on the server, since the server would need a save format
  change; another browser does not see it. Blood on the opponent's
  weapons is not kept.
- The yield needs plead mode, which needs the opponent badly hurt and you
  standing over it calmly.
- The weight readout is the weight at spawn, so it does not change at the
  terminal; the terminal shows figures, not what a point will make them.
- Every opponent starts from the same `clone.bold_pm`, so their
  temperaments do not differ by nature; grit does not offset pain beyond
  what `Feet.hurt` reads.
- The after-fight report is unchanged (the run's lines are on the death
  screen, over it).
- The long ring for firearms and the no-enemy practice arena are planned
  as their own designs (side list, arena selection).

### 10. The arena

Vertical areas, moving surfaces, destructible items, hazards that hurt you
nearby, cover; walls and floor as real materials.

Designed 2026-12-06 (`specs/2026-12-06-arena-design.md`): the field and the
ruin, heights and falls, weapons meeting the place's matter, pieces falling.
Part 2, hazards and the living place, designed and built 2026-12-06
(`specs/2026-12-06-hazards-design.md`): the ruin grown (stream, mill,
gatehouse, undercroft, tower), spikes, ice, hung things, water, fire,
mechanisms, and the clone weighing danger and taking chances. Merged and
deployed, not yet played. Climbing, structural stress and the rest later
(side list).

Absorbs: FEEDBACK 2026-11-15 idea 7.

### 11. Readout and bodies on the ground

Designed and built 2026-12-06/07 (`specs/2026-12-06-readout-and-bodies-design.md`),
all of it below; merged and deployed, not yet played. Leftovers in the side list.

- **A status and damage report per fighter,** in place of the one shared log
  (also Dwarf Fortress proposal 4, and the original design's never-built
  end-of-round summary).
- **The TAB stats view** (with project 4).
- **Ragdolls:** bodies and severed parts on the ground movable and limp.
- **Blood obeys gravity on any surface,** including a body lying flat.

Absorbs: FEEDBACK 2026-11-15 ideas 1, 2 and 4.

### 12. Fix-ups

Settled 2026-12-07 by project 12 (`docs/superpowers/specs/2026-12-07-fixups-design.md`,
its section 2 says what became of each item below). Kept for the record.

From 3E:

- The dagger and gloves are weak against a moving player; the sword lands 67 %
  on a slow strafer.
- The clone always picks the spear.
- After a shove its blows still land nothing on a held guard.
- The stomp is sent as a punch; no working hand means no stomp.
- The spear's finishing blow is a low thrust along the floor.
- A clone with a one-handed spear waits over a lying player.
- Hits on a lying body report "torso".
- The camera ignores the extra sink and the stomp's rise.
- Knees, shins and the back cannot be guarded; the server's guard has no level.
- A wound-carryover bug was reported and never reproduced.

Found in play, 2026-11-17 (owner: fix after the sound pass):

- **Blunt damage does not build: fixed 2026-11-18** (played by the owner:
  "feels right"). Any blow that bruises now deepens a bruise one
  level, to 3; fully bruised skin splits under a further blow from a hard head
  (fists never split skin); split skin and fat burst open under the next blow.
  Left as it was: crushed muscle, organs and bone still burst only under one
  blow of `blunt.burst` times their threshold. Bursting muscle on any repeat
  blow was tried and took a forearm off with three mace blows.

From earlier stages (full list in the inventory, section 4):

- The clone's carried sword gets in the way of frontal cuts.
- Sideways and backward steps draw as forward steps.
- Ribs and skull have no breaks.
- The clone walks at 1.6 m/s where the 3E design said 2.8.
- A dash inside a thrust; mace head weights: parked.
- The master design has no section for 3E or the buckler.

### 13. The weapon lab

Split out of project 6 (it was 6e) on 2026-12-03. **(owner)** "it obviously
follows from the work done in part 6, and gives us a way to actually
build/shape physical items with physical in-game properties, but it's not
about gameplay, which is what I'm focused on honing at the moment."

- Owner (earlier): "a parallel app to the current test level: a weapon lab
  that lets me or you design/model weapons… the placement of voxels, and
  assigning material/weight/whatever else to them".
- Needs 6a (items as voxel objects with a material per voxel): built.
- Designed and approved 2026-12-07:
  `docs/superpowers/specs/2026-12-07-weapon-lab-design.md`.
- **Built and merged 2026-12-08** (PR #2, save format 82): slices 1 to 4
  (voxel matter, the `/lab` page, templates, the test bench), then slice 5,
  the port: all 20 melee weapons are weapon files in
  `game/models/weapons/`; the owner said to re-record the moved test pins
  and put them in the game. Deployed 2026-12-07 (generation 27); the
  owner called the line of work done the same day. Not yet played.
- Port side effects to watch in play: the thick-gripped two-handers came
  out lighter (zweihander 2328 g, was 2864; executioner's sword 1813 g,
  was 2061), and figures built on weight and balance moved about 1% (the
  calibration is now 37.922 units per kN·s, a thrust share of 146 g).
- Left, outside this project: bow, arrows, guns, shields, gloves, fist and
  torch keep their old rows (not melee); a design saved in the lab is not
  put on a rack by itself (adding one is a small code change). The flail
  is a lab file on the `flail` template (version 2: a haft, a chain and a
  head; built 2026-12-08, project 2).

---

## The side list

Started 2026-11-19 at the owner's request: alternatives set aside while the
projects above are built in order, and new things that come up along the way.
Add to it as work goes; nothing here is scheduled.

- **Performance, from the 2026-12-23 review** (not started): one
  body drawn as limb boxes with its voxels found in the shader, as a
  prototype; the walls' wear and noise kept in the wall-paint texture; blood arcs
  drawn on the GPU with each landing worked out once; the Tower lowering its
  resolution when slow, as Shellshock does.

**From rules as data (2026-12-10):**

- Fold3 findings for the owner (the design's section 11): one writer at a
  time, so a slow write holds up every page; no range delete (a death once
  deleted about 6,700 voxel rows one by one); reading a view in the middle of
  a transaction split a death's graph work from about 440 ms to 5 ms (worth
  documenting in Fold3); no range re-key, so a dead body's voxels are copied
  to its corpse and resent (about 130 KB).
- Interest management (send each page only what is near it) and a kill-cam
  from the poses were left out of the design; body parting stays on the page.
- Joint angles in the motion store would let blows be checked by limb, not
  only by feet.

**Set aside when stats was chosen (2026-11-19):**

- Play slice 5 of the force model (walls and floor), which was merged
  unplayed, and tune the force model's open items (listed under project 3):
  the stick speed and pull time, the shield's share of the burden, how fleet
  the katana is.
- Items as matter (project 6): sharpness, and weapons that dull, chip or
  break. (Since built: 6a to 6d, 2026-11-25 to 12-03.)
- The readout and bodies on the ground (project 11). (Since built,
  2026-12-07; the arena, project 10, too, 2026-12-06.)

**Come up since:**

- Bones through the skin from hard falls (owner, 2026-12-09): "Falls from
  8m should also be pretty devastating, the bike inside the legs should
  pierce through the skin from the inside - maybe we slot this in for body
  physics refinements later" (the owner wrote "bike"; "bone" is a guess at what was meant).
- CLAUDE.md's free-keys list is out of date: I is now the deathmatch
  scoreboard and O the wound wrap (CLAUDE.md is untracked; fix it locally).

- A server-side check that a blow cannot pass through a wall (today only the
  browser cuts the swing short).
- Height as part of a body's size (stats, first pass, varies bulk only: the
  joints stay where the poses and swings expect them).
- Strength counted from the muscle voxels actually present, so that cut
  muscle weakens the arm directly (stats approach 2, set aside 2026-11-19: it
  would punish wounds twice today and move recorded tests).
- Reflexes and balance as figures (guard and parry exist to receive them).
- From stats slice 1 (2026-11-19), not done:
  - Corpses and cut pieces lose a body's shading (their figures are not sent).
  - The opponent's mind is not tuned for builds: a pudgy one with sword and
    shield barely attacks a circling player, an emaciated one chasing nearly
    never does.
  - The opponent will not take a great weapon off the rack for one hand, only
    spawn holding one.
  - Weight is the body's at spawn, not as it loses parts.
  - The browser's own body capsules (feet's radius, guard-cover heights) do
    not follow a body's girth; the server's hits do.
  - The demigod's cleave clears by about 3% with the executioner's sword at a
    middling roll.
  - A debug readout of the player's figures sits at the lower centre edge;
    remove it when the game leaves the test arena.
- From the demigod's force (2026-11-20), left as is on the owner's word ("it's
  fine as is"):
  - The keyed heavy slash crosses a body high (in beside the neck, out under
    the far shoulder), so even a demigod's takes the head and the top of the
    torso and does not part the trunk. On a straight path through the waist
    or crown to crotch the same blow parts a body. A lower, flatter arc would
    move the swing-key pins.
  - A carry-through (a cut that ends inside a body goes on through it) was
    tried and taken back: it moved recorded cases and did not help.
  - The opponent's roll covers the whole range, so a demigod-strength
    opponent (muscle up to 11000) can walk in.
  - The default, slight, emaciated and muscled bodies look alike front-on in
    the chooser.
- From growth and regrowth (stats slices 3 and 4, built 2026-11-20), not done:
  - The growth rates and caps are the builder's first guess; the owner found
    growing an emaciated body by play fun (2026-11-20). Not tuned.
  - Endurance and speed growth are counted by the browser; the server only
    bounds what it accepts.
  - The ` menu's change of frame, muscle or fat is still a full rebuild that
    wipes wounds and starts the life's growth over.
  - Fat does not shrink as endurance grows.
  - A cleanly severed stump bleeds until death or R; a large wound that only
    partly refilled closes whole.
  - Scar is one flat colour (no fading, no texture) and only a look.
  - The opponent never lives through a re-form, so its growth and scars are
    never seen.
  - Healing is after each kill (owner's pick). Healing over time, or by rest
    or bandages, was set aside.
  - **Armour that grows with the body** (owner, 2026-12-07): "when a stat
    like strength is leveled up enough, the voxels that are generated to
    illustrate muscular growth start to pop out of the armor — ideally the
    armor grows with the evolving body as stats increase." Likely cause
    (a guess, not checked): a worn suit keeps the shape it was fitted to
    while the body under it grows. Wanted: the suit re-fits to the grown body
    (as it is fitted at a spawn), keeping its own wear and damage.
- From blood, pain and the insides (project 5, built 2026-11-23), not done:
  - Arteries and the four new organs draw as muscle and gut; their own
    colours would move the pinned look in `bruise.test.mjs`.
  - The clocks hold the default body's measures only; named bodies untested.
  - Not built: vomit drawn; a roar or rougher gait in a surge; wind slowly
    returning after the crash (it empties); the clone's mind planning around
    pain or retching beyond the refusals.
  - A blade passing a belt roll without touching the body never hits it.
  - The forearm and wrist hold almost no artery voxels; a freed limb part
    bleeds at its limb's artery rate by rule. The trunk artery has a gap
    through the gut.
  - The duel simulator models no blood, pain or organs.
  - Seen only by the owner's play: flinch, surge, tremble, retching, spills,
    suffocation.
- From items as matter's design (2026-11-23), set aside:
  - ~~Sharpness that differs within one material.~~ Done 2026-12-08
    (weapon damage slice 7, the owner's pick): the whetstone (hold U, 3 s,
    anywhere) takes a mark level off each edge and point voxel of what a
    hand holds, and hones an unmarked one past forged (`items::HONED`,
    cutting at `wear.honed_pm` 1250 of its material's keenness, drawn
    brighter) until a mark ends it. The anvil (hold E within 1.6 m of it,
    4 s; it stands 7.5 m along the player's rack's wall, 1 m out) beats out
    pushed-in voxels and face marks. Lost voxels stay lost. The clone uses
    neither yet, and has no anvil of its own.
  - ~~Armour put on and dropped freely, at any time, in the real game~~:
    done by the TAB doll (project 11) and PR #25 (pairs, times per kind).
  - ~~The clone aiming at armpits, inner elbows and the backs of the knees,
    and reading damage on armour.~~ Built 2026-12-08 (the clone's armour
    tactics, see the status table). Left from it:
    - Untried against the server's voxels: whether its thrusts find the
      gaps as aimed (each some 60 mm), and whether WORN (8: 3 a voxel
      gone, 2 dented, 1 scored) is the right line for "battered". To judge
      in play.
    - The duel simulator does not judge the gaps: a thrust at the back of
      a knee counts as turned by the plate there.
    - It does not walk round to a gap (to the side for an armpit, behind
      for a knee); it takes one only where its circling brings it.
    - A battered piece is aimed at its part's middle, not at the dent.
    - Holes worn through a piece do not change its rack pick
      (`Blade.through` still reads a piece as whole).
  - ~~Armour's mass in knock-back~~: PR #25 (a parry's knock-back and a
    guard's push; the blows that land push no body yet).
- Left after 6a-6c were built (merged 2026-11-25):
  - Armour struck sheds no debris; bandages under plate are still drawn.
  - Cloth softens a mace a lot (crush 76 against 125 bare): to tune.
  - The clone's rolled suit (now only at `clone.stand` 0).
  - The chooser shows the suits as a row of names.
  - ~~Stone scuffs are not built~~ (done 2026-12-08, weapon damage slice
    5: a weapon meeting a block scuffs the face cell it met, a pale
    paint look (`Paint.SCUFF`), drawn on the page only and not kept by
    the server, as oil is); obsidian has no swing rows of its own.
  - ~~Lost voxels do not yet subtract a weapon's weight.~~ Done
    2026-12-08 (weapon damage slice 1): a part that lost voxels is weighed
    again from those it keeps (`items::worn_parts`), so a broken weapon
    swings, balances and turns lighter, and a thrown one hits lighter.
  - Recorded in the items-as-matter spec (sections 14 and 15) and missing
    here until 2026-12-08: ~~the browser's reach and contact still follow
    the weapon's row, not the worn item~~ (done 2026-12-08, slice 2: the
    server sends a `worn` frame per item, and the browser cuts its zones,
    parts and carried weight to it, `Weapons.wornRow`); ~~debris starts from
    the browser's default drop place, not where the item broke~~ (done
    2026-12-08, slice 3: from the hand that held the item it broke off); ~~a thin steel blade cannot be snapped by one blunt
    blow; bone does not damage a blade~~ (done 2026-12-08, slice 4: a
    blade struck blunt snaps across the row met when the blow reaches
    `wear.snap` × the sum of its metal voxels' thicknesses squared, none
    over `wear.snap_fill_mm`: a mace heavy snaps an épée or a rapier, not a
    broadsword; an edge or point that meets bone is marked at
    `wear.bone_pm` of the momentum there, bone leading blunt). Weapon
    damage slice 6 (2026-12-08): what broke off a weapon can be taken up
    with E; the server writes it a weapon file from its voxels (the
    design it came off gives each voxel's fill and zone), held by its
    broken end (4 rows), on the first template that takes it, kept in
    `{data}/broken` (`broken::arm`). Too small (under 6 rows) it stays
    debris.
  - Found 2026-12-08, failing on main since the lab port (PR 2): the
    server test `the_arms_frame_names_each_weapons_weight` and 7 client
    tests in figures, gloves, throw and weapons `.test.mjs` still expect
    the old parts lists (the dagger's `pommel` part, old grams).
  - The clone picks the morning star over the mace beside a shield (reach).
  - Taking a one-handed weapon while a two-handed one is held leaves the
    two-handed one in the other hand (before 6c too).
  - The heavy-plate neck is a small target (29 of 118 sword thrusts land in
    the simulator); the simulator's clone has the default body, so it never
    makes the spear's thrust through plate.
- Left after 6d was built (merged 2026-12-03):
  - ~~Pieces knocked loose by a heavy blow or a cut strap; a stand that
    refills on its own; taking from the other body's stand~~: PR #25.
    Left: a knocked piece drops at the feet, it does not fly; a pair's
    other side stays on; the clone's mind never takes from your stand
    (the server lets it) and does not pick a knocked piece back up; the
    stand's empty times are kept in memory (a restart starts them again);
    stripped pieces left lying and refilled ones add up on the floor.
  - The mannequins use the default body's post and shoulders: a bigger
    body's pieces hang wider; a growth re-form does not refill the stand.
  - With two mannequins in reach, E aims at the nearer, not the one looked at.
  - The clone reads only your right hand (a left-hand weapon reads as fists);
    against fists it takes full light plate.
  - A menu-dressed clone mid-trip keeps dressing; a menu that strips it bare
    mid-fight reads as lost pieces.
  - The clone walks back from its stand (its first blow about 10 s later).
  - Armour weighs nothing in the duel simulator.
- Every item a physical thing to be paired and arranged (the owner,
  2026-12-06, on throwing the bow: "this gets back to our eventual aim of
  making all items, accessories, weapons, and armor/clothing physical items
  that need to be stacked/paired/arrange appropriately to be used"): a
  quiver as its own item to wear, take off and pick up; arrows as loose
  items. Throwing slice 3 gives each body a carried quiver place only.
- A throw that the server refuses: the owner saw a mace and a morning star,
  held one in each hand, seem to fly and stay in the hand, again and again
  (2026-12-06). Not reproduced; the page now shows the refusal's reason
  ("can't throw: ...") so the next sighting names the cause.
- Left after the bow was built (merged 2026-12-05):
  - A blow that crosses only the part of a lodged shaft sticking out does not
    snap it (the browser's contact test does not know shafts).
  - A skidding arrow drops rather than flying on deflected; arrows do not
    mark or hole a shield; an arrow in a shield is drawn only while the
    shield is in a hand and cannot be fetched (R brings it back).
  - The bow on the back is not solid; no move animation for the change-over;
    the stave's limbs do not bend; the full draw stops about 4 cm short of
    the jaw (the rig's arms); no sounds.
  - The clone stands still to draw, never answers your bow with its own, and
    its "you keep away" reason (8 m, 2.5 s) is constants, not knobs.
  - The duel simulator's wounds for arrows are a stand-in (a torso or head
    hit fells).
- Left after throwing was built (merged 2026-12-06):
  - No wind-up pose (the arm does not draw back; only the ring shows it), no
    streak behind a thrown thing, no sounds. The thing is still drawn in the
    hand for a moment after the throw, until the server's holds arrive.
  - Holding a wind-up does not spend wind.
  - A thrown thing in a shield cannot be taken out (R brings it back), as an
    arrow in a shield.
  - Carried arrows are not drawn (the E offer names the count); the carried
    quiver has no size limit; a fetch with a bow whose quiver is full is
    refused.
  - The clone: stands to wind up and throws only at a full wind-up; never
    throws a shield, nor at you when you are down, nor while pulling; does not
    insist on what it threw; its draw retry (1 s) and give-up (5 s) are
    constants, not knobs. It throws its bow early only when you come in on it.
  - The duel simulator's throws are stand-ins (a point always lodges; an edge
    or a blunt face falls at the body's feet).
  - Never seen at a real frame rate by a builder: the flight, a dagger or spear
    lodging from a throw, the clone's sidestep from a real wind-up, a thrown
    bow hitting a body. No feel yet for the wind-up time, speeds, spin, or the
    clone's 1.5 s wait and 4 to 10 m band.
- Arena leftovers set aside by its design (2026-12-06): climbing and more
  involved traversal (the owner: "definitely want to support climbing or
  more involved traversal at some point"); structural stress ("c later for
  sure"); hazards (fire, spikes, a pit: "b is the desired experience"; built
  since, as the arena's part 2); moving surfaces; several or generated arenas; a
  deliberate shove off a ledge; loose pieces of the place as improvised
  weapons.
- Left after arena slice 1 (2026-12-06, on `arena`):
  - The jump reaches 1.2 m for every body (bodies are all one height), not
    waist height by each body's own; nothing in the plan is climbable between
    1.2 m and 2 m.
  - Blood under the gallery or bridge also shows on the deck above it (one
    paint cell per column).
  - The overhead view's camera ignores height.
  - A dotted line into the sky shows in some views (also in the old build).
  - The duel simulator's arena runs are melee only; high ground and cover are
    measured by walking the clone to its spot, not by a bow duel.
- Left after arena slices 2 and 3 (2026-12-06, on `arena`):
  - Falling onto another body; no landing sound.
  - A page can leave a fall unreported (the page moves the bodies); the server
    only caps a reported one.
  - Off-feet landings are harsh at the defaults (a 3 m fall on the back crushes
    into the gut); `fall.blow_pm` is the knob.
  - The clone's map is not yet told when blocks change (`Nav.touch` waits for
    slice 5).
- Left after arena slices 4 and 5 (2026-12-06, on `arena`):
  - Knocked-out blocks vanish rather than lying as rubble; pieces fall
    straight down and never topple; no structural stress (set aside).
  - The server holds, rests and lands bodies by the original plan, not the
    changes; the page says where a body stands on a changed place.
  - Whether a weapon lodges in a block is the page's call; the server judges
    the block and the wear. Edge bites only in clicked swings. The place does
    not mark thrown things.
  - A crush death reads as a fall.
  - The clone knows nothing of breaking: it does not cut the bridge, nor keep
    out from under a piece. The duel simulator's place never breaks.
  - Cutting the bridge down takes about ten sword heavies (a plank in one, each
    beam in two at both ends): to tune by play.
- Set aside by the hazards design (2026-12-06): cold as a body state (chill,
  numb hands, death in icy water); thrown water (buckets); fire spread by
  wind; weather; day and night; the clone planning around hazards (luring,
  setting fires ahead); climbing ropes and chains; general heat (a forge,
  metal glowing, tempering) beyond a hot weapon.
- Left after hazards (2026-12-06, merged unplayed; details in each slice's
  "What was built" in the hazards design):
  - None of it is played yet, and 60 fps is unmeasured in a visible window.
  - Spikes strike only falls, not a walk or a push into them. No knock-down on
    ice (the game has no temporary knock-down).
  - One water level per basin; the current goes by flow box. Items and pieces
    do not float; no splash, sound or wet look. Oil spilt on water is lost.
    Ice load and fire heat are counted per open page (two pages count twice).
  - Fire: braziers and candles burn contained; burnt timber is gone, not left
    as charcoal; no fire sound, no embers; a pot on its shelf does not break.
  - Mechanisms: turning parts stay solid where built and turn only in the
    drawing; the wheel's paddles carry no one; doors cannot be barred; the
    chandelier does not scatter its candles; a body carried up the lift shaft's
    top is not caught.
  - The clone: no roll when aflame (no body can lie down at will); it cannot
    take off armour, so in plate it drowns in the cistern; it does not light
    torches, throw oil pots or spring the trap; smoke does not blind it. Its
    two chances are cutting a rope over you and dropping the portcullis.
  - The hollow sim rows slowed (meets 12.1 to 18.6 s, 4.8 to 10.7 s): the
    clone no longer "meets" from the floor above, it walks round and down.
- Left after project 11, readout and bodies (2026-12-07, merged unplayed;
  details in each slice's "What was built" in its design):
  - None of it played yet; 60 fps unmeasured in a visible window, and the
    paint atlas's GPU cost unmeasured.
  - The cistern in plate: heavy plate floats only with 9 of 10 kinds off
    (about 18 s at 2 s a kind) and a body faints 8 s out of wind, so the
    clone may still drown on the server: set `armour.strap_ms` (about 1.5 s)
    or let it shed sooner, as it wades in.
  - Ragdolls: broken bones are not loose hinges; corpses do not burn;
    ragdolls do not meet each other or items; the limp living are not
    counted against `rag.awake_max`.
  - Down: the clone does not lie down to duck or play dead; `cower.js` on a
    down clone; the sim's player does not swing back from the ground.
  - Blood: blocks fallen or moved by a mechanism are painted at their plan
    place; a walking body brushing a wall does not smear it; wet and tacky
    are the page's only (a reload dries all); no rain (it should wash blood
    away, with weather).
  - Logs: the water's tint and washing are not told; heard lines have no
    direction but "behind you"; a fall after a shove is told as a fall;
    "the armour held" lines and a corpse's report page.
  - TAB: things at your feet other than armour are not listed (E takes
    them); Guard has no weight row for a roll (a console warning). (A pair
    in two drags and one strap time for every piece: fixed in PR #25.)
- Left after project 12, fix-ups (2026-12-07, merged unplayed; details in
  each slice's "What was built" in its design):
  - Behind a sword guard the clone now cuts at the guarding hand and forearm
    (the sim's `guard` row went from 4 % to 100 % landed, all there): judge
    in play.
  - The two-handed spear's drive is 20 degrees down, not steep (steeper, the
    lead hand lets go). The mace heads still draw heavier than they weigh
    (3.7 and 5.5 kg of iron against about 1.2).
  - Ribs and skull: thresholds from fixed test swings only; nothing mends a
    bone; not measured with armour, the stomp or the clone's blows; the sim
    and the clone's mind do not know of them. Voxels a rib or the skull
    drives in are not in a strike reply's totals.
  - Steps: the new step numbers are constants in `motion.js`, not knobs;
    running across at full speed may look frantic; the pelvis does not turn
    to the travel.
- Left after project 8, creatures (2026-12-07, merged; details in each
  slice's "What was built" in its design):
  - Slices 2 to 5 and the doll not yet played as a whole; open questions
    1 to 5 taken as guessed.
  - The skeleton keeps the humans' shared bones (owner): its forearm is 2
    voxels across, so a sword cuts it about as well as a mace crushes it.
  - The automaton: the clone does not pry; a jammed limb is not locked at
    its angle on the page; the player's oil leak does not reach the floor;
    oil stains draw as dried blood after a reload; a knocked-off plate drops
    at its feet; no pry progress on the HUD and no reach check; it cannot
    leave the cistern (no slope out).
  - The orc wears a man's suit; the death screen and the new readout words
    are seen by tests only; some seen-log lines for rare events not built.
  - The sim: no push (`skeletonpush`), the woman is a man there, crawling
    blows posed from a standing root.
  - Set aside by the design (its section 17): cut-off parts that stay alive
    (owner: later), the rarer kinds as women, plate for a skeleton, rust,
    repair, an undead that rises.
- Mobs, set aside 2026-12-07 (owner: "that can wait for a 'real' level"):
  creatures that linger in parts of a level (skeletons in the basement, an
  orc in the tower) beside the one opponent; respawned enemies drawn from the
  creature kinds already are. The creatures design's section 13 lists the
  seams (every kind lookup takes a body id). Needs a real level first, and
  its own design conversation.
- Ranged part 3 leftovers (2026-12-08):
  - Bullet holes are this page's only: lost on a reload (the block's chip is
    kept); a round meets a block at its muzzle speed, not the speed it
    arrived at.
  - The duel simulator has no guns, longbow or crossbow on its rack.
  - The clone with a gun often idles in the arena's stream at spawn until it
    sees you; it fires from up to 35 m.
  - The crossbow looses ordinary arrows: the design's heavier square-pointed
    bolts are not built.
  - Knives and javelins: no chest strap of five knives (or drawing one with
    Y on an empty hand), no javelin carrier on the back; knives do not go on
    the belt; the clone's Gear never goes to the rack for them.
  - Pre-existing failures on main since the weapon lab merge: the server's
    `the_arms_frame_names_each_weapons_weight` and the client's
    `a_strong_enough_body_unlocks_a_great_weapons_one_hand`.
- Weather, added 2026-12-08; designed, built and deployed 2026-12-09 (generation 37, `docs/superpowers/specs/2026-12-08-weather-design.md`); the original note follows. Owner, in
  their words: "weather effects, fog that meaningfully obscures vision, rain
  that accumulates water over time, obscures vision with droplets,
  especially when looking up, snow that accumulates into thick drifts that
  slow movement, obscure vision if standing still, all weather effects
  being subject to various weather strength parameters, I.e gentle snow vs
  blizzard. I'm inspired by ps2 era games like msg2 that had beautiful
  weather effects that actually affected gameplay". In short:
  - Fog that really hides what is far off.
  - Rain that builds up water over time, with droplets on the view (more
    when looking up).
  - Snow that piles into drifts that slow you, and settles on the view when
    standing still.
  - Each with a strength setting (gentle snow to a blizzard).
  Likely seams: the place's water (hazards) for standing rain, the movement
  model's ground for drifts, the senses for what the clone can see.
  Owner, later the same day: the first weather tests happen in the practice
  arena with no enemy (see Arena selection below).
- Firearm quality of life, added 2026-12-08 (logged, not designed or
  built). Owner, in their words: "firearm quality of life improvements:
  automatic reload when the end of a magazine is reached, more satisfying
  firearm sound design (reloading, bullet hit sounds, shot sounds, manual
  reload sound, holstering, etc." In short:
  - An automatic reload when the magazine runs empty.
  - More satisfying gun sounds: shots, bullet hits, reloading (automatic and
    manual), holstering.
  The sounds belong with project 1 (Sound): do them in that pass. See also
  the firearms leftovers above (holes lost on reload).
  Added the same day, owner: "for firearm quality of life improvements, i
  think we should also consider on-body magazine storage which can be
  destroyed (shot, explodes, cut/battered with melee) or dropped.
  accumulating new magazines should physically place them on the body.
  certain types of clothing/armor (like a plate carrier) allow for greater
  placement points for magazines". In short:
  - Magazines carried on the body, as matter: they can be shot, explode,
    be cut or battered, or be dropped.
  - Picking up magazines puts them in a place on the body.
  - Gear such as a plate carrier adds more magazine places.
  Builds on the true inventory's body places and worn gear (project 6
  close-out, `specs/2026-12-08-inventory-and-gear-design.md`).
- Arena selection, added 2026-12-08 (logged, not designed or built).
  Owner, in their words: "in addition to character + body type selection,
  we should allow for the ability to select an arena, so we can emphasize
  different sorts of tests. we should bring back the original minimal
  square dueling chamber, keep the current ruin/keep and refine it to test
  things like weather dynamics, and add a firearms-only arena with plenty of
  cover and destructible environment details (thinner walls, glass, etc.),
  so we can explicitly test out gunplay". In short:
  - Pick an arena beside the character and body choice.
  - Bring back the original minimal square duelling chamber.
  - Keep the current ruin/keep, refined as the place to test weather (see
    the Weather entry above).
  - A new firearms-only arena: lots of cover, destructible details such as
    thin walls and glass.
  Builds on the arena leftovers' "several or generated arenas" (above).
  Added the same day, owner: "for the firearm-only level, the player and
  opponent should be equipped with more modern armor variants, like urban
  camoflogue fatigues, knee protectors, steel boots, plate carrier, molle
  netting, modern helmet, etc." In short: in the firearms arena both
  bodies wear modern gear (urban camo fatigues, knee pads, steel-toe boots,
  a plate carrier, MOLLE webbing, a modern helmet). The plate carrier ties
  in with the on-body magazines under firearm quality of life (above).
  Added the same day, owner: "to the additional level/arena backlog item,
  I'd like to add a concept around a non-enemy area, so I can practice
  things like movement, platforming, navigating the environment, and so on.
  I'd like this arena to be where we perform our first weather tests. this
  arena could be used to dial in all kinds of movement, from ordinary
  walking/running/jumping, to fall damage, to climbing, to scaling, to
  crawling/rolling, etc. there should still be hazards in the form of
  environmental hazards, but no enemy presence. maybe we can experiment
  with npcs with limited talk/dialog capabilities, or an npc as a means of
  triggering other game state, like outfit changes, etc." In short, a
  practice arena with no enemy:
  - For dialling in movement: walking, running, jumping, fall damage,
    climbing, scaling, crawling, rolling; platforming and finding a way
    through the place.
  - Environmental hazards stay; no opponent.
  - Where the first weather tests happen (the Weather entry above; earlier
    the refined ruin was named for weather).
  - Maybe NPCs: limited talk or dialogue, or an NPC that triggers other
    game state, such as changing your outfit.
  Builds on the arena's hazards (project 10, part 2) and bodies on the
  ground (project 11: down, rolling, crawling).
- Levelling up, for when the game is more than a test arena. Owner
  (2026-11-19): "more general experience points can be allocated as part of a
  leveling up experience, think like elden ring, but the stat increases
  actually change your body". Builds on growth through use (stats).
- Hands, arms and weapons in first person (owner, 2026-12-08): "I want to
  re-evaluate how hands/arms interact with weapons, and how arms and hands
  and weapons show up in the first person view viewing mode. Right now most
  weapons work fine, but larger weapons or two handed weapons take up a lot
  of the view, especially during above head power strikes. This issue is
  exacerbated when the player body is physically larger, it's sometimes
  very hard to see what's happening in the game."
  First pass built 2026-12-08 (docs/superpowers/specs/2026-12-08-first-person-view-design.md):
  the clear centre (PR #13, deployed generation 28). In first person the upper arms are hidden, and the
  player's own arms and melee items dither see-through over the middle of
  the screen near the eye (items half as much; a bow or gun stays solid).
  Drawing only. Tune by playtest: Camera.CLEAR (clear_in 0.18, clear_out
  0.45, clear_near 0.55 m, clear_strength 0.75). Still open: the hands and
  holds themselves (the item below), and whether a wider clear area or a
  scale for body size is wanted.
- Hands on ranged weapons (owner, 2026-12-08): "it's clear our model's
  hands weren't well-designed for grasping ranged weapons, so I'd want to
  do a focused visual iteration pass on how hands interact with ranged
  weapons, how they're positioned in two handed holds, etc". Goes with the
  item above. **First pass built 2026-12-08** (with aiming, below): the
  trigger hand's fist now closes round a gun's grip (raked, thumb high,
  not the sword fist turned 90°); a long gun's butt sits in the shoulder
  pocket with the body bladed 35° and the other hand under the fore-end;
  a one-handed gun is held a little right of and under the eye. Left:
  the rifle's support hand still lands near the magazine (the left arm's
  shoulder limit stops it reaching further across, 5 to 8 cm short);
  the hand has one finger joint and no thumb joint, so there is no
  trigger finger or wrapped thumb without a rig change; the bows'
  hands not touched.
- Ranged aiming (owner, 2026-12-08: "revisit how the reticle/aiming
  system is handled so ranged attacking is a little more useful"; owner
  chose crosshair plus zoomed aim, no hip spread). **Built 2026-12-08:**
  with a gun or bow in hand a crosshair shows in first and third person;
  shots go toward what it is on (third person aims true now, the camera
  over the right shoulder); it reddens over the clone and ticks on a hit;
  it opens with the kick. `F` held with a gun or bow aims instead of
  guarding: the view zooms 2x, turning slows to match, you walk, and the
  gun comes up nearer the eye (`F` no longer lets a draw down). Left:
  the red test is a capsule round the clone, a little generous at the
  edges; the clone does not use the aimed pose.

- Face merging parked (2026-12-18, draft PR #176, off by default): yard −19% / Tower −12% faces but no fewer pixels; first blood on a merged face forces a chunk redraw (~30 ms yard, ~260 ms Tower). Revisit if face count becomes the bottleneck.

---

### Shellshock leftovers (2026-12-15)

- The worn wheel is well over the arena's ~550k face budget (919k). If it runs slow, thin the statues' grain, the weeds and the railings first.
- The shotgun's pellets (about 780 momentum each) never get through power
  armour: each breaks ceramic away for another gun to finish. Heavier shot or
  a slug if it should kill on its own.
- Other pages' rounds are tracers only; they are heard as a shot but do not
  throw a muzzle flash there.
- Aramid is "dented" by blunt blows like cloth; it should only take cuts and points.
- Bots pistol-whip at close range instead of firing.
- Shellshock bots' outfits (2026-12-16): the insurgents are left out (no ballistic armour); the heavy powered suits may slow bots down; the class screen's preview shows the chosen armour without the kit's gun.
- Native bots have no fall of their own on death yet (slice 6e): until they
  do, a bot's corpse is laid the moment it dies (`dm::lays_at_death`), so it
  drops at once instead of standing frozen until its respawn 4 s later.
  Turn that off, or make it wait, once native bots ragdoll.
- A respawning bot was seen for a frame as a bare body (no outfit) where it
  stood before it was dressed (Ed's recording, 2026-12-17).
- Balance knobs to judge in play: `armour.shatter_mm`, the ceramic and aramid
  rows of the item materials (aramid's point resistance decides whether a
  pistol goes through a broken patch).

## Open questions

- **Ticks:** would a tick-based model of time help anything? (Owner's question,
  not looked into.)
- **Keys.** Nobody has allocated keys across the unbuilt projects: a wrap key,
  suit-cycling keys, test aids. Taken since: O (wrap a wound), E (pull, take),
  Y (throw, with a hand's button), M (mute). Free letters are few (I, U, digits).
  Test aids could move to the tuning panel.
- Should blood loss decide a fight or mostly weaken?
- Should a lost finger bleed as a one-minute wound?
- Should the sword's thrust be a true puncture in flesh?
- May either fighter use either rack? Built that way without a ruling.
- The clone changes weapon at most once per 20 s; the owner's word was
  "proactively".

## Considered and not chosen

Kept so they are not proposed again by accident, and can be revived.

- **Dash:** invulnerability frames (owner: "Physical only").
- **Clone:** knowing the whole game state; a rulebook mind; the mind on the
  server; only re-arming when disarmed; disarm before the kill; fighting
  several enemies at once (owner: "not multi-enemy fighting"; reversed
  2026-12-07: mobs, then set aside until a real level; side list).
- **Bleeding:** a meter; unlimited bandages; bandages on a shelf by the rack; a
  bandage that fully stops what it covers; the nerve strand standing in for the
  artery (replaced by real arteries, 2026-11-17).
- **Armour:** wear per weapon or per part; 10 mm or 5 mm item voxels.
- **Projectiles:** arrows that cannot be pulled; knives only; a clone that is
  only a target.
- **Calls nobody ruled on, each reversible:** aiming a bandage at a chosen
  wound; waking from a faint; wrapping another body's wounds; ~~wielding a
  broken-off weapon end; repair and sharpening~~ (built 2026-12-08); visors and closed helmets;
  glancing hits and arrows slowing with distance; feints by cancelling a swing;
  partial sight; learning between bouts; clone against clone; taunts; fire and
  poison arrows; ricochets.
