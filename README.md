# Voxel duel arena

A small tester arena for a fighting game with no health bar. One player moves around an empty room next to a clone of themselves, so movement and the feel of a fight can be judged without other systems in the way. Stage 1 built the arena, voxel bodies stored in fold3 with tissue types, and live tuning. Stage 2A added the broadsword: aimed swings that carve the clone's voxels on the server, charged attacks, a reticle drawn on the body, and a list of what the clone can no longer do. Stage 2B-1 adds what a cut leaves behind: a part cut through comes off, falls as a loose piece and can be cut again where it lies; the clone drops the sword it holds when its hand goes or its grip fails; wounds bleed as short-lived red voxels and paint the body, the floor and the walls; and a clone missing a leg kneels, sits or drags itself, while one that loses its head crumples. Stage 2B-2 adds five more weapons (mace, morning star, spear, dagger and punching gloves), a rack on the wall to swap them at (hold E), and blunt damage: blows that bruise skin, crush flesh and dent it, break bones so that a limb hangs and kinks at the break, and knock parts off. An overhead camera came next. The last piece of stage 2B gives both bodies eyes that a weapon can destroy or a blunt blow can swell shut; an eye that does not see turns its side of the player's view into a colourless murk, where noise shows the shapes as fading outlines (see Eyes and blindness below). Blood runs heavier than before, and walking through it smears it and leaves footprints. The clone still does not attack and keeps its broadsword. The clone fighting back and bandages come in later stages.

## Running

Clone the reference repositories first (they are git-ignored). `game/Cargo.toml` depends on `.reference/fold3` by path, so the build fails without it:

```
gh repo clone urcades/paperdoll .reference/paperdoll && git -C .reference/paperdoll checkout 6c047992c8ee364a2f3d9af789f1fdc6a0055019
gh repo clone urcades/paperdoll-viewer .reference/paperdoll-viewer && git -C .reference/paperdoll-viewer checkout 07e1b22909f0c3d3ec11780b7fc2cd987fda4570
gh repo clone flowercomputers/flowerpanel-gallery .reference/flowerpanel-gallery && git -C .reference/flowerpanel-gallery checkout 9e33554c5485129e11a49a931b77a101598ee451
gh repo clone flowercomputers/fold3 .reference/fold3 && git -C .reference/fold3 checkout 81cc0704ad7f4d69d1255e05b4145428697577b7
```

Then start the server and open the page:

```
cargo run -p duel
```

Open `http://localhost:8090`. The server listens on `127.0.0.1:$PORT` (`PORT` defaults to 8090), or on `0.0.0.0:$PORT` when `BOG_DATA_DIR` is set, as it is on a box. `GET /healthz` returns `ok`.

Each body can be exported as a paper-doll/v3 document: `/body/1.json` is the player and `/body/2.json` is the clone. To check an export, save it to a file and run `node crates/paperdoll/tests/schema.mjs <file>`. It exits 0 when the document is valid.

## Controls

- Click the page to capture the mouse. Moving the mouse then turns the view.
- `W` `A` `S` `D`: walk (2.8 m/s). Hold `Shift` to run (8 m/s, `move.sv_maxspeed`). Double-tap a direction to dash.
- `Space`: jump.
- Left mouse (or `X`): light attack. Right mouse (or `G`): heavy attack. A click swings at once; holding the button holds the weapon drawn back and charges for up to 0.9 s, and releasing strikes harder and faster. The ring on the reticle shows the charge. A held spear or dagger is drawn further back the longer it charges, and the thrust or stab then drives further (to the same end point). With the gloves, light is the left fist and heavy the right; with one working hand, both clicks punch with that hand. Holding nothing, you punch bare-fisted (the gloves' punches, weaker: see Weapons): you stand with your arms down and the arm rises into the punch.
- The swing depends on how you are moving at the press and on the weapon's style. Looking up or down aims it.
  - Blade weapons (broadsword, mace, morning star): standing or backing off is a diagonal slash, strafing right or left a level sweep or backhand, moving forward a straight stab, in the air a chop, just after a dash a lunge.
  - Dagger: stabs only, the point driven along the blade. Standing or moving forward a stab, strafing a hook-stab from that side (the point comes round, then drives in), backing off a short draw-stab, in the air a steep downward plunge, just after a dash a lunging stab.
  - Spear: thrusts only, the rear hand a third of the way up the shaft and the butt behind it. Standing or moving forward a thrust, strafing a short jab to that side, backing off a draw-back thrust, in the air a downward plunge, just after a dash a lunge. A click is a short jab (about 0.45 m of point travel); a full charge draws the spear well back and drives it about 0.86 m.
  - A one-handed weapon held in the left hand (see `E`) swings the same swings mirrored: the blade still crosses the way you asked (strafing right still sweeps right to left), and the strike names the swing you asked for.
  - Gloves (fists) and bare fists: standing a jab (light) or cross (heavy), moving forward a straight, strafing either way that attack's fist's hook (light left, heavy right) sweeping inward, in the air a downward hammer fist, just after a dash a lunging straight.
- The reticle glows on the voxels the weapon will meet and is dashed when the clone is out of reach. For a blunt weapon it marks where the head will land. When only a spear's shaft or a haft could touch (you stand too close for the head), the path is thin and dim with a small "too close" and no ring.
- `E` (hold for 0.5 s): at the rack, face a weapon within 1.6 m and hold E to swap: what you hold goes back to its own place on the rack and the weapon you faced comes to your hand. Standing within 1.2 m of a weapon lying on the floor (the clone's dropped sword), hold E to pick it up. A hint at the bottom names the weapon and a ring fills while you hold. A one-handed weapon goes to your right hand while it can grasp, else to your left. The spear is taken in both hands while both grasp; with one, it is taken in that hand alone (its one-handed grip, see `Q`). With no hand that grasps there is no hint. It does nothing during a swing or charge, with the panel open, until your last swing has recovered, or when the hands cannot take it.
- `Q`: change grip, one hand or two. The broadsword, mace and morning star are one-handed and can be held in two hands; the spear is two-handed and can be held in one; the dagger and the gloves have one grip and `Q` does nothing. In two hands a sword, mace or morning star hits harder (force ×4/3), winds up and strikes faster (×5/6) and takes longer to recover (×5/3); it is carried in a two-handed guard (hands together by the belly, the left under the right on the handle) and swung with its own two-handed swings: the same variants as in one hand, but a heavy swing standing is an overhead cleave. The spear in one hand is the reverse (force ×3/4, faster, recovery ×4/5): carried couched under the forearm, held at its middle (1.2 m each side of the hand), it thrusts with the one arm, shorter (about three quarters of the two-handed reach). The change happens when the server confirms it; the new grip is named briefly at the top (`two hands` / `one hand`). Until then (at most 0.5 s) a click swings nothing, so no swing is made in the grip going away. Blood on the weapon stays where it was across a grip change. During a swing or its recovery the top says `finish the swing first`; with only one hand that grasps, two hands say `needs both hands`. The grip stays until the weapon changes: a reload keeps it, `R` and a swap give the default grip back. Losing a hand while holding a weapon in two hands lets go with that hand and keeps the weapon in the other (in the left when the right goes); a spear taken with one hand (hold `E`) is held in one.
- `R`: restore both bodies. It also ends the death and unconscious screens below.
- `[` and `]` (a testing aid): move your own left or right eye on, through the server: seeing, swollen shut (8 s), gone, seeing again. Press one twice to lose that eye; both twice to be blind.
- `P`: the clone fights or is passive. The arena starts with the clone fighting: it walks up to you and attacks with what it holds, through the same swings, contact and strike rules as yours (see What happens to the clone, below). `P` makes it passive, the clone of before (it turns to you and backs away, `clone.evade`), and `P` again sets it fighting. `clone fighting` / `clone passive` shows briefly at the top. `R` keeps the mode; after `R`, a load or `P` the clone waits one of its pauses before its first attack.
- `F` (hold): guard. What you hold rises into a guard in about 0.12 s, where your look puts it: looking level a middle guard before the chest, looking down a low one, up a high one (in the overhead view, at the hovered part's height). The blades and the one-handed spear hold the weapon out to your left and up, where the clone's slash comes in; keep facing the clone or its blows get round it. A blow that meets the guard goes through the clash rule (see What happens to the clone and design section 25): most are stopped, each pushes you straight back a little (away from the clone), and enough of them knock the guard open: your weapon arm is thrown along the blow and for 1.05 s you cannot attack or guard and move slowly. Guarding you walk (no run or dash). Pressing an attack lowers the guard and swings; with `F` still down it comes back after the swing. Charged heavies come through weaker and cut you. Bare-handed, `F` raises your forearms, which are flesh: they stop nothing. A dagger guard covers almost nothing, and the clone's slash goes round the gloves' guard. The guard is shaped for a standing body: once you are down (kneeling, sitting or lying), holding `F` stops nothing.
- `C` (hold): crouch, 0.3 m lower, walking at most 0.8 m/s, no run, dash or jump. Your swings come from the lower shoulder. Ignored on your knees, sitting or lying.
- `B` (hold, a testing aid): the clone guards, the same way, toward its look (at your head), while `B` is down and for at least 0.4 s after the press; meanwhile its mind does not attack. Strike its guard: `X` stops on it; repeated `G` knocks it open on the 3rd or 4th, and a light pressed at once after the last heavy lands.
- `K` and `L` (a testing aid): the clone swings at you once, light (`K`) or heavy (`L`, held through its windup and half the charge time), with what it holds (holding nothing, it punches), the same visible swing it fights with, aimed at the middle of your chest (at your highest point when you are down). Passive, it is first turned to face you when you are within 2.5 m; fighting, it turns at its own pace. It must be within reach: passive with `clone.evade` on it backs away and the blow falls short. A press while its swing runs or another is waiting is ignored; the clone's own cadence applies.
- `H` (a testing aid): the clone's held weapon makes one heavy level blow through your right wrist as you stand (the left wrist once the right hand is gone), so a hand comes off in one press, whatever you hold (with the spear the blow also nicks the torso; with a weapon in two hands the blade's short end is kept short so the left hand, just below on the handle, stays on and keeps the weapon), and the left hand can be tried. Sent at once, with no swing drawn; passive, `clone.evade` must be 0 for it.
- `V`: cycle the views: first person, third person, overhead (and back to first). The view's name shows at the top for 1.5 s after each change. In first person, looking down leans the eye forward and down (up to 0.25 m and 0.05 m at 60°; 0.05 m forward with the gloves on, so the eye stays behind them), and your own head, neck, torso and hips are not drawn: you see your arms, weapon, legs and feet and the ground ahead.
- `` ` `` (backquote): open or close the tuning panel. Opening it releases the mouse and ignores movement keys until it is closed.

In the overhead view (a fixed camera south of you, looking down at 50°; the near wall is not drawn):

- The mouse is a visible crosshair cursor; there is no pointer lock, and clicks attack at once.
- `W` `A` `S` `D` move up, left, down and right on the screen, whichever way you face. The camera follows your feet and leans a little toward the cursor (15 % of the way, at most 1 m).
- Your body turns toward the cursor, torso first. The swing a key would make is chosen in your body's frame (moving toward where you face is forward), as in the other views.
- The body part under the cursor (within about 12 px) is tinted: a warm yellow when the swing a click would make now meets that body, a dim grey when it cannot reach. A loose piece is tinted whole. A click swings at that part from where you stand: the swing is aimed at the part's middle height (each style by its own rule, within its limits), or level at chest height when nothing is hovered. While a charge is held the aim follows the hover; a swing begun in one view keeps its aim if you change view.
- The swing's path is drawn on the arena as in first person, seen from above (dashed and dim when it meets nothing; a thrust's short path is a ring); the voxels it would meet glow as before. There is no centre dot; the charge ring is drawn at the cursor.

- Hold J: the clone sweeps each joint through its range, for judging the joints. Only while the clone is passive (`P`) and not swinging.

When you are hurt (the clone's blows):

- A lost leg puts you down as it does the clone: kneeling, sitting or dragging, at its slow speeds (0.45, 0.3, 0.2 m/s), with no run, dash or jump. You can still swing from the ground. A lost or useless sword hand drops the sword, which falls from the hand; pick it up with the other (hold E) and it is held, carried, drawn and swung in that hand, in every view, and still is after a reload. A weapon held in two hands stays in the other hand when one goes (see `Q`). With the gloves on, a glove goes with its hand (once less than half of the hand is left) and both clicks punch with the other; a punch whose own fist is lost while you hold it ends unstruck. With both hands gone nothing swings and nothing is offered.
- **Dead:** the world dims under `YOU DIED`, the cause (for example `Decapitated by a sword`, `Brain cut by a sword`) and `press R`. Nothing but `R`, `V` and the panel does anything; a swing you were drawing back is dropped. A reload shows the same screen.
- **Unconscious:** the view goes to murk with `UNCONSCIOUS — press R` and you are locked the same way. Nothing heals, so only `R` ends it. (Only a blunt blow to the head does this; the clone holds a mace only if it takes one up from the floor.)
- When the clone dies, `CLONE DEAD` shows briefly at the top, where the view's name does.

What happens to the clone:

- A part cut through comes off the body as the blade passes and falls. Whatever its hand held falls with it. A piece lying on the floor can be cut again where it lies.
- Walking into a resting piece nudges it. Pieces never block you.
- Walking into the clone is blocked: the two of you stand apart like upright cylinders.
- Fighting (the start; `P` switches): it walks to you at 1.6 m/s, stopping at 0.85 of the reach of what it holds (never nearer than the two bodies' widths: the sword stops 1.12 m off, the spear 1.63 m, the dagger 0.63 m, a bare fist 0.52 m), turns to face you at its turn rate, and when you are within reach and in front attacks: mostly light clicks, some heavies, now and then a charged one, with a pause of 0.6 to 1.2 s after each swing's recovery (the `clone.*` knobs). Its head looks at yours. It aims at the middle of your chest. When you are down and awake it crouches to strike, stands 0.8 of its usual distance from your body's middle (never so near that it stands over your head: a downed body is kept 0.15 m clear of it, and the clone keeps its distance outside that) and aims half way up your body. When you are dead or unconscious it stands over you. Losing its sword hand drops the sword; once it lies on the floor within 1.2 m and the other hand grasps, the clone takes it up in that hand (`swap 2 floor <id>`) and fights on left-handed, else it punches with the hand it has. With no hand that grasps it only follows. Down on its knees or dragging itself it comes on at its posture's pace and attacks from there (the swing is worked out as if standing, so it lands low). Its swings are visible and paced as yours: windup, hold, active stage, recovery, the hit pause when its blade meets you, and what it does to you shown as its blade passes.
- Passive: it turns to face you and edges away when you are close (slower the more it has lost), as before.
- A blunt blow bruises, crushes, breaks or knocks parts off instead of cutting (see Blunt damage below). A limb whose bone is broken right across hangs and cannot be used.
- `R` also restores both bodies' eyes and opens every shut one, removes every piece, wound, stain and bruise, mends every break, puts every weapon back at its starting place (the swords in both hands, the rest on the rack) and stands the clone up at its starting place.

## Weapons

Six weapons, each a row in the database (`game/src/arms.rs`): a grip, a business end made of zones (each cut, crush or pierce), and light and heavy attacks. A seventh row, `fist`, is the bare fist: never an item, it is what a body with nothing in either hand strikes with. Which contact a voxel gets is decided on the server from where along the weapon it was met and which way the weapon was travelling, never from the swing's name. A strike must name a weapon the player holds.

Grips (`Q`): a weapon's own `hands` is its default grip; its other grip exists exactly when its `light-<g>h` attack row does. The broadsword, mace and morning star have `light-2h` and `heavy-2h` rows (force ×4/3, wind-up and active ×5/6, recovery ×5/3: the broadsword's heavy is 667 base momentum, 350/167/800 ms, against 500, 420/200/480); the spear has `light-1h` and `heavy-1h` (force ×3/4, wind-up and active ×5/6, recovery ×4/5) and a shape row `spear-1h` (the same spear held at its middle: 1200 mm ahead of the hand, 1200 behind), which is never an item. The grip held is the number of `holds` lines naming the item.

| Weapon | Hands | How it hits | Reach (business end, grip) | What it leaves |
|---|---|---|---|---|
| Broadsword | one (right, else left) | cuts (edged) | 900 mm, grip 120 | slices; takes parts off; where a cut stops it crushes what it rests on |
| Dagger | one (right, else left) | stabs only; its point pierces where it travels along the blade, and soft tissue costs it less (`pierce_pm` 590; bone always its full shear) | 280 mm, grip 100 | narrow stabs: a light stab goes the blade's reach through soft tissue and stops at bone; a heavy stab passes the ribs; a charged stab to the neck sprays |
| Spear | both (one with `Q`, or when only one hand grasps) | the point pierces on a thrust; the shaft and a point swung across are blunt | 1600 mm ahead of the rear hand (shaft 1300, head 300), 800 mm of butt behind it | deep narrow tunnels, organ hits, bleeding high for their size; the shaft bruises |
| Mace | one (right, else left) | crushes (blunt); head 180 mm at the end | 700 mm, grip 120 | bruises, crushed flesh, breaks; a charged blow takes a hand off at the wrist |
| Morning star | one (right, else left) | crushes; its head also drives 3 spikes | 850 mm, grip 120 | what the mace leaves, plus small punctures that bleed |
| Gloves | both, no item | crushes with a soft zone (110 mm, wrist to knuckles); drawn as round boxing gloves over the hands | fist: 110 mm | bruises; charged, crushes rib bone and breaks forearms; never opens skin |
| Bare fist (`fist`) | any one grasping hand, holding nothing | a soft zone like the gloves', smaller (90 mm, 38 mm half-thick); light 60, heavy 120 base momentum (gloves 100, 230) | 90 mm | an uncharged heavy punch bruises and breaks nothing; never opens skin |

Weapons are solid (stage 3B-1; design section 24). A blow whose path meets the other body's held weapon, carried or swinging, is compared with it at the first moment they touch. If the two are within 25 % of each other both swings stop. Otherwise the stronger wins: a winning blow goes on weaker and cuts what lies behind; a losing blow stops at the weapon and cuts nothing past it. A carried weapon brings little (a carried sword about 13 against a sword light's 88). A weapon struck near its tip brings less than one struck near the hand. A dagger's or spear's thrust brings 3.5 times its blow. The losing swing halts where the weapons met, both swings pause for the hit pause, and the knocked weapon's arm gives (up to 0.3 m at the tip, over a quarter second).

## Blunt damage

- A blunt weapon never shears. It spends its momentum crushing, a layer of voxels at a time along the way the blow travels.
- Skin and fat are tough: a blow bruises them (a level from 1 to 3, stored with the voxel) until it is heavy enough to split them. Bruise level 1 is a cool pale mauve, level 2 dark purple, level 3 near black purple, darkest at the centre of the blow. A bruise is not blood and not the reddening round a cut, and it stays until reset. Repeated blows deepen it.
- Flesh under a blow is crushed: drawn darker and pushed in a little along the blow (a dent), and the skin over crushed flesh is drawn dented and darker. Crushed flesh bursts (is removed, as crumbs and drops) under a heavy enough blow, or a second one.
- A limb's bone is cracked when some row of it keeps at most half its bone (the limb still works; the skin over it is bruised dark) and broken when it is crushed right across. A broken limb stops working and hangs from the break, bent 25 degrees there, folding away from the striker; a broken leg gives way and the clone goes down. Ribs and skull do not hang.
- A part comes off a blunt blow only when the muscle across it has been burst. Crushed muscle still holds a limb on; crushed bone, skin and fat do not. A mace blow across the wrist takes the hand off at full charge.
- What kills: more than 5 % of the brain destroyed (removed, or crushed by a blade or point that stopped in it), or less than 27 % of the brain left intact (blunt crushing counts here only); or more than 10 % of the heart destroyed (removed; a blow that only crushes the heart does not kill). Under half the brain intact the body is unconscious. A body that is not alive lets go of what it holds.
- The gloves' zone is soft: it only ever bruises skin and fat, however hard the blow.

## Blood

- Wounds bleed harder than in stage 2B-1 (the `blood.*` defaults under Tuning). A fresh spurt or spray gushes: three times its rate at first, falling to its own over 250 ms (not for wounds already open when the page connects). Spurts are thrown at 3.2 m/s and sprays at 6.5 m/s in a 28° cone, and the pulse dips deeper between beats.
- Pools spread to about twice the area they did: a drop landing on a wet floor cell makes it solid, a pool's edge wets one bare cell beside it, and blood on a full wall cell runs down to the first cell with room.
- Moving through blood smears it (the browser; the cells go to the server as paint): a foot that plants in a pool drags it along the way the body moves (along its facing when nearly still), takes a level off the cells under it, and the sole then leaves fading prints on clean floor for six steps (level 2 for two, level 1 for two, then patchy). A boost along the floor smears under both feet. A lying clone, and a piece or dropped weapon sliding on the floor or against a wall, smear where they touch; a body within 0.45 m of a wall smears it at shoulder height as it moves along. Within one page load smearing never adds blood. The server keeps the higher of a cell's old and new level, so after a reload the cells a smear lowered are back at their old level while its streaks and prints stay: stored blood can only grow. Blood on bodies and weapons is not smeared.

## Eyes and blindness

Each body has two eyes, each a row of two voxels in the face at eye height, a darker shade of the skin (the body's left eye is on its +x side, the viewer's right when facing it). Behind each eye the skull is opened: the 3 bone voxels behind it are fat, so a point that goes in through the eye is not stopped by bone and can reach the brain. Eye tissue is soft, about like fat to cut or pierce.

- **Lost:** an eye is lost when fewer than half of its voxels are left intact (removed or crushed), by any weapon. It stays lost until `R`. Having each eye is a capability bit (`caps` bits 6 and 7, after grasp 0 and 1, stand 2 and 3, conscious 4 and alive 5; fully capable is 255). The clone's list says `left eye lost`, `right eye shut`, or `blind` when both are lost.
- **Swollen shut:** a blunt blow that bruises the skin beside an eye, or lands on the eye too weakly to crush it, shuts that eye for a time set by the bruise level the blow's momentum gives that skin: 3 s, 5.5 s or 8 s for levels 1, 2 and 3 (`sight.shut_*_ms`). A second blow restarts it at the longer of the two times. The last second clears gradually. The gloves never crush an eye; they shut it, usually for 3 s. The server keeps a deadline per body and eye and sends the time left (the `eyes` frame); a deadline that has passed reads as open, so no timer is needed.
- **What blows to an eye do** (the clone standing still, rolls 850, 1000 and 1150): any dagger stab or spear thrust into an eye, even a click, takes one of its two voxels (so the eye still counts as had) and kills through the opened orbit (6 brain voxels removed); a light sword slash across the face takes both eyes and leaves the clone alive; a glove jab or a mace click that reaches an eye or the skin beside it shuts it; a mace heavy click crushes both eyes (lost). A lethal full mace or morning-star blow to the back of the head knocks off the front of the skull and face as a piece, because of the opened orbits.
- **Seeing** with an eye means having it, it not being shut, and the body being conscious and alive. An unconscious or dead body sees nothing.

What the player sees when an eye does not:

- **First person:** that half of the screen. **Third person and overhead:** the body's blind side, everything on that side of the vertical plane through the head along the way the head faces, turning with it. The edge is soft (6°, `sight.blend_deg`). Both eyes: the whole view.
- **The murk:** there the floor, walls, sky, both bodies, weapons, pieces and blood are all drawn in one dark, colourless grey that keeps 12 % of the shading (`sight.murk_keep`), so large close shapes can just be made out. It is never flat black. The swing's drawn path, the preview glow and the overhead hover tint fade out in it; the HUD text, the swap hint and the panel are never murked. A shut eye's side fades back in as it opens.
- **Noise:** in the murk, sounds show what is near as pale voxel outlines. Each noise sends a ring out along the floor at 12 m/s (`sight.ring_speed`); what the ring has passed shows the borders of its voxels' faces (bodies, weapons, pieces, blood drops), the floor's 1 m grid lines and the walls' top, foot and corners, and fades over 1 s (`sight.outline_ms`), dimmer further out, at 0.7 of full brightness (`sight.outline`). Nothing beyond a noise's reach lights. Noises and how far they reach: either body's footfall 2 m; a swing beginning (at the hand) 2.5 m; a blow landing 8 m, × (1 + 0.5 × charge), × 1.25 for a blunt head; a piece or dropped weapon first touching the floor 5 m; the clone going down 5 m; a rack swap 2 m. At most eight show at once. Standing still and silent shows nothing new. With both eyes seeing nothing is recorded and the frame is exactly as before.

## What you can do

1. Cut the clone's forearm through: it drops, tumbles and comes to rest; the stump drips; the piece drips for a few seconds; skin near both cut ends is reddened; blood collects under the stump.
2. Do the same with a charged sweep: the forearm is flung further.
3. Cut the sword hand off, or cut the nerve above it: the sword falls separately.
4. Cut a leg below the knee: the clone goes down onto the stump and shuffles away from you. Cut a leg at the thigh: it goes down onto the other knee and a hand. Cut both: it drags itself by the arms.
5. Cut the neck part-way: it sprays without the head coming off. Cut it through with a heavy (a light blow, even fully charged, does not take the head off): the head falls (a charged heavy throws it further), the body crumples and a pool grows.
6. Cut a loose piece in two.
7. Reload the page: pieces, the dropped sword, stains, wounds, and the clone's place and posture are as they were. Blood on your own blade is not kept.
8. Walk into the clone: you do not pass through.
9. Walk to the rack (the wall behind where you start), hold E facing the mace, and walk away holding it with the sword hung on the wall.
10. Hit the clone's bare upper arm with the mace: a click leaves a bruise; heavier a dark bruise and crushed muscle under it; a charged blow breaks the bone, the arm hangs bent at the break and the sword drops. A second heavy click breaks an upper arm about half the time, by the fourth about nine times in ten.
11. Charged mace across the wrist: the hand comes off and is flung. Charged mace to the shin: the clone goes down. Charged mace to the head: it dies (at higher rolls pieces of skull come off). A mace click to the head does not kill (the owner: "Only when charged"); a half charge can leave it alive but unconscious.
12. Spear: thrusts only. A click pokes into muscle and stops at bone; a charged thrust to the chest goes through to the heart or lungs and spurts; a charged thrust to the head kills.
13. Gloves: fists up; jabs bruise; a charged cross to the ribs crushes the rib bone under whole skin from anywhere the fist reaches (out to about 0.8 m); skin never opens; a punch to the head never crushes the brain.
14. Cut the clone's sword hand off, then walk to the sword where it fell and hold E to pick it up.
15. Press `[` twice: the left half of the view (first person) or the body's left side (third person, overhead) turns to murk. Walk: outlines ring out from your feet and fade. Swing a mace into the clone: it and the arena round it light up for about a second. Press `]` twice as well: all is murk. `[` and `]` once more each to see again.
16. Stab the clone in the eye with the dagger: the eye goes and the clone dies. Jab it in the eye with the gloves: its list says `left eye shut` for about 3 s.
17. Walk through a pool: the step smears it the way you walk, and your soles leave fading prints for the next six steps.

Sections 16 and 17 of the design say what has and has not yet been seen in a real swing, and what is known and left.

## Tuning

The panel on the right edge lists every live tuning value, one number field each. Values are stored in thousandths (for example, gravity 27500 is 27.5 blocks/s²). A change applies at once. The server refuses a value that is not a number or is outside the knob's bounds, and keeps the old value. The reset button restores every default.

The knobs added in stage 2B-1 (shown here in real units; the panel shows thousandths, so 600000 is 0.6 m/s):

- `sever.*`: how a cut-off piece starts and how many are kept.
  - `sever.fling`: how hard the blade throws a piece, 5 mm/s per unit of the momentum the blade has left when it leaves the body (a full heavy charge starts with about 1550). Default 5000 (stored), range 0 to 100000. `sever.push_mm_s`: the push away from the body that every piece gets, 600 mm/s. `sever.max_speed_mm_s`: the fastest a piece may start, 9000 mm/s.
  - `sever.max_pieces`: loose pieces and items kept, 64; past it the oldest piece at rest is removed. `sever.bridge_min`: how many structural neighbours a bone or muscle voxel needs to hold a part on, 3. `sever.crumb_max`: a freed group smaller than this many voxels is not made a piece, 6.
- `blood.*`: read by the browser, except the two limits. (The defaults were raised with the eyes: the owner found the old ones "a drizzle".)
  - `blood.rate`: a multiplier on how hard wounds bleed, 3.0 (was 1.0). `blood.drip`: the drip a wound on a body falls to and keeps, 5 drops/s (was 1.5). `blood.min_rate`: the least peak rate of a fresh wound however small, 10 drops/s (was 4).
  - `blood.fade_ms`: how long a wound takes to fall toward its drip, 14000 ms (was 6000). `blood.piece_dry_ms`: how long a wound on a loose piece takes to run dry, 4000 ms. `blood.max_drops`: drops in the air, 3000 (was 800).
  - Server-side limits: `blood.max_wounds`, wounds kept per body, 16; `blood.max_cells`, painted floor and wall cells kept, 60000 (at most 120000).
- `clone.*`, read by the browser: `clone.evade` turns the passive clone's turning and backing away on (1000) or off (0), and with it off the passive clone stands still; `clone.evade_range_mm` is how near you must come for it to back away, 1800 mm. The fighting clone (`P`) ignores both and reads: `clone.walk_mm_s`, its walking pace standing, 1600 mm/s (down, its posture's slow pace); `clone.light`, `clone.heavy`, `clone.charged`, the shares of light clicks, heavy clicks and charged attacks (600, 250, 150 per mille; a charged attack is light or heavy evenly and holds for 40 % to 100 % of `strike.charge_ms`); `clone.pause_min_ms` and `clone.pause_max_ms`, the pause after each swing's recovery, drawn between 600 and 1200 ms.
- `clash.*` (stage 3B-1, design section 24), shown in real units:
  - `clash.carried_pm`: what a carried weapon brings, as a share of its light attack's base momentum, 0.15 (0 to 1).
  - `clash.two_hands_pm`: what two hands on the struck weapon multiply that by, 1.3 (1 to 3).
  - `clash.tip_pm`: the share a struck weapon brings at its tip, falling in a straight line from all of it at the start of its blade, 0.5 (0 to 1).
  - `clash.even_pm`: how near even both stop, within 0.25 of the larger (0 to 1).
  - `clash.thrust_pm`: what a dagger's or spear's thrust brings against a weapon, swinging or struck, 3.5 times its blow (1 to 10).
  - Read by the browser: `clash.give_ms`, how long a knocked weapon's arm gives, 250 ms (0 to 2000); `clash.give_mm`, how far its tip is pushed at most, 300 mm (0 to 1000).
- `guard.*` (stage 3B-2, design section 25), real units:
  - `guard.raise_ms`: how long a guard takes to rise, 120 ms (0 to 2000; the browser reads it too).
  - `guard.momentum_pm`, `guard.length_pm`: a guard's weight is its weapon's default-grip heavy base momentum × 1.15 plus its length in mm × 0.55 (0 to 10 each).
  - `guard.glance_pm`: the share of its weight a blow travelling along the guarding weapon meets, 0.5 (0 to 1); one straight across meets all of it.
  - `guard.hold_pm`: the load a guard holds before it is knocked open, 1.2 times its weight with hands (0.1 to 20).
  - `guard.drain_per_s`: how fast the load drains, 100 a second (0 to 10000).
  - `guard.open_ms`: how long a guard knocked open leaves the body open, 1050 ms (0 to 5000).
  - `guard.push_mm`: how far a met blow pushes the blocker at most, 170 mm (0 to 1000; read by the browser through the `clash` frame).
- `crouch.*` (read by the browser): `crouch.drop_mm` how far the crouch lowers the body, 300 mm (0 to 600); `crouch.speed_mm_s` the fastest crouched walk, 800 mm/s (0 to 8000); `crouch.ms` how long going down or up takes, 150 ms (0 to 2000).

There are 93 knobs in all.

The knobs added in stage 2B-2 (eleven; real units again). The first two groups are what a player is most likely to move.

- `blunt.*`: how a blunt blow treats the body.
  - `blunt.burst`: crushed flesh bursts (is removed) at this many times its crush threshold, and fresh flesh does in one very heavy blow. Default 2.75, range 0 to 100. It trades a charged mace taking a hand off at the wrist against the same blow taking a shin off, and a skull cap coming away from a charged blow to the side of the head.
  - `blunt.split`: skin and fat split (are crushed) only at this many times their crush threshold, and bruise below it. Default 30, range 0 to 100.
  - `blunt.bruise_1`, `blunt.bruise_2`, `blunt.bruise_3`: the momentum reaching skin or fat that bruises it to level 1, 2, 3. Defaults 80, 560 and 600 units (a broadsword heavy click starts at 500 units), range 0 to 100000. `blunt.skin_cost`: what a bruise costs the blow, as a share of crushing the voxel, 0.3 (range 0 to 10).
- `break.partly`: a limb bone is cracked where a row keeps at most this share of its bone: 0.5 (range 0.1 to 0.9).
- `cam.down_forward` and `cam.down_drop`: in first person, how far the eye leans forward and down when looking 60° or more down (eased in from level): 0.25 m and 0.05 m.
- `strike.thrust_cos`: a pointed zone pierces when its point travels within this cosine of its own axis (a thrust), and cuts or crushes otherwise: 0.82 (range 0.5 to 1.0). The browser reads it too and judges each sample of a path the same way (a dagger's hook-stab meets as an edge in its arc and pierces once it drives in). `strike.pierce_cost`: what a pierced voxel costs, as a share of cutting it: 0.5 (range 0.05 to 1.0).

The overhead view's knobs (eight, `cam.over_*`, read by the browser; real units): `cam.over_pitch_deg` how far below level the camera looks, 50° (20 to 85); `cam.over_fov_deg` its vertical field of view, 30° (10 to 90); `cam.over_dist` its distance from the look-at point, 22 m (5 to 80); `cam.over_follow` how fast the camera catches up with your feet, 8 per second (0.5 to 30); `cam.over_lean` the most it leans toward the cursor, 1 m (0 to 4); `cam.over_turn` how fast your body turns toward the cursor, 540°/s (90 to 2000); `cam.over_pick_px` how far beside a part the cursor still picks it, 12 px (2 to 40); `cam.over_waist` the share of the turn the waist takes before the feet come round, 0.5 (0.3 to 1).

The eyes' knobs (nine, `sight.*`, read by the browser). Unlike the other `_ms` knobs, `sight.*_ms` are stored in plain milliseconds (3000 is 3 s); the others are thousandths as above: `sight.shut_1_ms`, `sight.shut_2_ms`, `sight.shut_3_ms` how long an eye stays shut for a bruise level of 1, 2, 3: 3000, 5500, 8000 ms (500 to 30000; read by the server's strike); `sight.clear_ms` the fade back in at the end of a shut, 1000 ms (0 to 5000); `sight.murk_keep` the share of the shading the murk keeps, 0.12 (0 to 0.6); `sight.blend_deg` the soft edge of the blind side, 6° (0 to 30); `sight.ring_speed` how fast a noise's ring travels, 12 m/s (1 to 60); `sight.outline_ms` how long an outline takes to fade, 1000 ms (100 to 5000); `sight.outline` an outline's brightness, 0.7 (0 to 1).

How much running in adds to each weapon is not a knob. Each weapon's share of the speed bonus (`strike.speed_gain`) is `speed_pm` in its row (`game/src/arms.rs`): broadsword 1000 (all of it), dagger 200, spear, mace and morning star 250, gloves 150, per mille.

## Messages

Every message is one WebSocket frame. Text frames are `<name>` on the first line and the body after it, and the names are what the browser dispatches on (`game/client/net.js`). Lengths are millimetres, angles milliradians, unless the layout says otherwise (`game/src/wire.rs` has them all).

| Direction | Message | Meaning |
|---|---|---|
| server to browser | `scale` | millimetres per voxel (20) |
| server to browser | `anatomy` | the 16 parts and their joints, as JSON |
| server to browser | `tuning` | every knob, `<key> <value>` per line; sent on connect and whenever one changes |
| server to browser | `arms` | the weapons and their attacks, as JSON: per weapon `grip_mm`, `length_mm` (also `blade_mm`), `hands`, `speed_pm` and its `zones` (from and to in mm along the weapon, contact, half thickness, contact area, `pointed`, `soft`, `spikes`); per attack the base momentum and the three stage times |
| server to browser | snapshot (binary, kind 1) | every voxel of one body; one per stored body, pieces included; 7 bytes a voxel: part, x, y, z, tissue, state and the mark (a bruise level 1 to 3 on intact skin or fat, a dent direction 1 to 26 on crushed tissue, else 0) |
| server to browser | `pieces` | one line per loose body: id, kind (piece or item), origin, birth time, item, whether it rests, where it is, its starting velocity and the pose it was cut in; always sent on connect (bare when there are none) and again when it changes |
| server to browser | `wounds` | one line per open wound: body, number, part, cell, outward direction, size, class (drip, spurt, spray), whether it is a cut face, time; on connect and when it changes |
| server to browser | paint (binary, kind 3) | every painted body voxel and floor or wall cell with its strength; on connect only |
| server to browser | `breaks` | one line per broken limb segment: body, part, segment (0, or 1 for a shin), level (1 cracked, 2 broken), the part-local row of the break; sent bare when none; on connect and when it changes |
| server to browser | `holds` | one line per hand that holds something: body, hand (0 left, 1 right), item id, weapon. A two-handed weapon and the gloves have a line for each hand with the same item id; on connect and when it changes (also when an item moves) |
| server to browser | `rack` | six lines, one per rack place: place, item id and weapon, or `- -` when empty; on connect and when it changes |
| server to browser | `stance` | where the clone stands and its posture; on connect only |
| server to browser | `caps` | which parts work and what each body can still do (bits: grasp left and right, stand left and right, conscious, alive, has its left eye, has its right eye); on connect and when it changes |
| server to browser | `eyes` | one line per body with a shut eye: body, milliseconds left on its left eye's shut, then its right's (0: open); bare when none; on connect and whenever a shut changes |
| server to browser | `death` | one line per dead body, in body order: body, attacker, weapon, attack, variant, cause (`head`, `brain` or `heart`), contact (`edged`, `blunt` or `piercing`), whether a point went into an eye (1 or 0); the blow that killed it, kept until reset; bare when none; on connect and whenever it changes |
| server to browser | changes (binary, kind 2) | voxels of one body added, changed (a bruise or dent is a change of the mark) or removed; the same 7-byte records |
| server to browser | `clash` | sent just before `struck` when the blow met the other body's weapon: attacker, defender, outcome (`T` went through, `S` stopped, `B` both stopped), where along the path (per mille), the share of the blow kept (per mille; 0 unless `T`), and the blade's direction there; when the struck weapon was guarding, a tail ` g <push_mm> <open_ms>`: how far the blocker is pushed and, if the guard was knocked open, for how long from the meeting (`clash\n2 1 B 0 0 -835 -533 -136 g 87 0`) |
| server to browser | `struck` | the reply to the sender of a strike: id, voxels removed and crushed, where it stopped, momentum, absorbed, then the ids of the pieces and items it made |
| server to browser | `error` | a refusal; one from a `strike`, `rest`, `paint`, `stance`, `swap`, `grip`, `guard` or `eye` is prefixed with that word |
| browser to server | `strike` | a swing: weapon (it must be one the attacker holds), attack, variant, speed, charge, the weapon's path, and the pose of every body it passes (a piece by its transform); then, only when a struck body's weapon is swinging, `w <n>` and per such body `<body> S <attack> <charge>`. A body whose swing a clash stopped has its strikes refused quietly (`strike: clashed`) for its recovery |
| browser to server | `guard` | `guard <body> <0\|1>` (body 1 or 2): raise or lower that body's guard, stamped with the server's clock on arrival; raising a raised guard keeps when it rose. Refused (`error` starting `guard:`) for another body, a dead, unconscious or knocked-open body (`body N is opened`), one still recovering from a clash, or over 20 a second (`slow down`). A body knocked open also has its strikes refused quietly (`strike: opened`). Every guard is lowered on a new connection and cleared by `reset` |
| browser to server | `grip` | `grip 1` or `grip 2`: hold the weapon in that many hands. No reply of its own: `holds` changes (two lines naming the item for two hands). Refused (`error` starting `grip:`) with nothing held, a weapon without that grip (`the dagger has no two-handed grip`), still recovering from a strike, over the rate, or when two hands are asked and both do not grasp (`both hands must grasp to hold the <weapon> in two`). A strike in the other grip names that grip's attack (`heavy-2h`, `light-1h`); one naming the wrong grip's is refused (`strike: the <weapon> is held in one hand` / `in two hands`) |
| browser to server | `swap` | `swap rack <place>` or `swap floor <item body id>` (the player's), or `swap <body> rack <place>` / `swap <body> floor <id>` for body 1 or 2 (the fighting clone uses `swap 2 floor <id>`): take that weapon and give up whatever is held. No reply of its own: `holds`, `rack` and `pieces` change. Refused (`error` starting `swap:`) when empty, out of range, still recovering from a strike, over 4 a second, or when the hands cannot take it |
| browser to server | `rest` | where a loose piece or item has come to rest |
| browser to server | `paint` | up to 256 painted spots; at most 20 messages a second |
| browser to server | `stance` | where the clone stands and how, once it has settled; at most 5 a second; the clone only |
| browser to server | `eye left`, `eye right` | a testing aid: move the sender's own eye on (seeing, shut for `sight.shut_3_ms`, gone, seeing with its voxels put back); at most 4 a second |
| browser to server | `reset` | restore both bodies, every weapon and clear everything below |
| browser to server | `set <key> <value>`, `reset-tuning` | change one knob, or restore every default |

The connect order is `scale`, `anatomy`, `tuning`, `arms`, one snapshot per body, `pieces`, `wounds`, `breaks`, `paint`, `holds`, `rack`, `stance`, `caps`, `eyes`, `death`. The `pieces` frame ends the snapshots. A strike's `struck` reply goes to the browser that sent it; the other message kinds that change go to every connected browser, except `paint` and `stance`, which are sent on connect only.

## State

All stored state is a fold3 database in `data/arena` (`$BOG_DATA_DIR/arena` when `BOG_DATA_DIR` is set). The data directory is created at start. On start the server spawns the two bodies only if none are stored, and tuning overrides persist across restarts.

What is stored: the voxels of the two bodies and of every loose piece, each with its mark byte (a bruise level or a dent direction); the broken limb segments (`breaks`, derived from the voxels after every strike); the loose pieces and dropped items with where they rest; every individual weapon and where it is (in a hand, on a rack place with its home place, or lying on the floor), with which weapon each hand holds; open wounds; each shut eye's deadline (server milliseconds); paint on body voxels and on 20 mm cells of the floor and walls; the clone's place and posture; the last 256 strikes; when each body's swing a clash stopped may strike again (`clashes`, about a second); each body's guard (`guards`: since when it is raised, 0 when down, its load and when that was worked out, and until when it is knocked open); and tuning overrides. Nothing about the crouch is stored. Positions, velocities in flight, blood drops, the discoloured skin, the hanging of a broken limb, and the stains on a blade or a rack weapon are not stored: they live in the browser, so stains on weapons are gone after a reload. A restart keeps the arena exactly.

Reset (`R`) restores both bodies whole (so bruises, dents, breaks and lost eyes are gone, and every shut eye opens), removes every piece, floor item, wound and stain, returns every weapon to its starting place (a sword in each body's right hand, the other five on rack places 1 to 5), and stands the clone at its starting place, and clears every guard. It keeps the strike log and tuning.

Run `rm -rf data/arena data/arena.format` to clear everything. Next to the store sits a marker file, `data/arena.format`, holding the format that wrote it (`FORMAT_VERSION` in `game/src/schema.rs`, 38 at this commit; the schema of views, `SCHEMA_VERSION`, is 13); the server checks it before opening the store and writes it once the store has opened. If the marker names a different format, or the store has no marker, the server opens nothing and deletes nothing: it renames the store aside to `data/arena.v<format or unknown>-<unix seconds>`, prints one line saying the saved arena was from an older version and where it was moved, and starts a fresh arena. A store another server is using (its lock held) is refused, not moved: the server says so, changes nothing and exits with status 1. The server binds its port before it touches the store, so a second server on the same port stops before reading anything. So a change to the body shape or the schema (with its `FORMAT_VERSION` bump) needs no manual step, and old arenas can be removed at leisure. The store also carries the format in a cell of its own, as a second check: if that differs from the code's while the marker matches, the server prints the error and exits with status 1, moving nothing.

## Tests

```
cargo test --workspace
node --test game/client/test/
```

Seventeen slow or printing checks are marked ignored. The severing timing is worth running, in a release build:

```
cargo test -p duel --release --lib -- --ignored apply_time --nocapture
```

The calibration scans print what each weapon does to the real body and are the way to retune a weapon (read section 17 of the design first):

```
cargo test -p duel --release --lib -- --ignored weapons_scan --nocapture
cargo test -p duel --release --lib -- --ignored weapons_rates --nocapture
cargo test -p duel --release --lib -- --ignored repeated_scan --nocapture
```

`weapons_scan` prints every row of the weapons table at rolls 850, 1000 and 1150, standing still and running in at 8 m/s (`SCAN_MM_S=<mm/s>` picks one speed); the same rows are asserted standing still by `weapons_on_the_real_body`. `weapons_rates` prints strikes per second and starting momentum for every attack. `repeated_scan` prints the break level after repeated heavy clicks. `eye_strike_table` prints what dagger, spear, sword, glove and mace blows to an eye do, and `head_blows_scan` the blunt head blows. `how_often_a_normal_cut_clips_the_carried_sword` replays the recorded player strike lines against the clone's carried sword, and `measure_clash_lines` prints what recorded clash lines bring and come to (`CLASH_LINES=<file>`, optionally `CLASH_SET=key=value,...`); the lines are recorded by `node game/client/tools/record-clash-lines.mjs`. `measure_guard_lines` replays the recorded guard lines (the clone's blows into the player's guard, `game/client/test/fixtures/guard-lines.json` and `guard-lines-gloves.json`, recorded by `node game/client/tools/record-guard-lines.mjs` and `… --gloves`) at rolls 850, 1000 and 1150 with the guard raised and down (`GUARD_SET=key=value,...` sets knobs, `GUARD_ONLY=<text>` filters), and `measure_guard_repeat` strikes one line (`GUARD_KEY`) again every `GUARD_EVERY` ms (2500) on a raised guard. The other ignored checks are `calibration_scan`, `mace_click_scan`, `bare_heavy_scan` and `two_handed_heavy_scan` (older scans), `strike_sized_commit_time`, `cost` and `print_body`.

The Rust tests cover the paperdoll kernel port, body generation, the database and server, the fold3 library, and every strike rule: the weapon rows, zone and contact, blunt blows, breaks, what holds a part on, the swap and the rack. At this commit the `duel` library has 524 tests (and 17 ignored scans) and `game/tests/server.rs` 62, including the weapons clash (where a held weapon is, the first meeting, the clash sum, the owner's four examples replayed from recorded lines) and the guard (its weight, rise, load, drain, push and opening, the `guard` line, and the owner's guard examples replayed from recorded lines). The Node tests (827) cover the client's movement, input, rig, gait, swings, cuts, reticle, voxels, panel and network code, pieces, blood, paint and its smears and prints, the clone and its postures, the camera, the overhead view (its camera, movement, turning, part picking, aim and what it shows), the weapons, spear, dagger, fists, gloves, bruises, breaks and rack, sight (which eyes see, the blind side, the murk), noise (rings, fades, footfalls, the shader's shared arithmetic) the mortal player (its state, the death and unconscious screens, the cause's words, the lock, the notices) and either hand (the mirrored left-handed swings and their aim, which hand punches, the bare fist, what the rack offers, the gloves on the hands that are left, the `H` blow) and grips (`Q` and what it may ask, the grip's rows and attack names, the two-handed swings and the left hand on the handle, the one-handed spear, the clone carrying in its grip, the carried pose eased across a change of grip) and the clone attacking (each fighter's strike lines and replies, results held by the struck body, the clone's swing by its orders, its mind's walk, stand-off, attacks and pauses, the reach measured from each weapon's swing and judged by the frame-by-frame contact test, its view of the player, `P`, and the clone's floor swap) and the weapons clash (held weapons as solids, the contact test meeting them, the strike line's tail, halts, pauses and the arm's give) and block and crouch (the guard poses swept by the look and inside the joints' limits, what the clone's slash meets first, the guard's record, its lines, push and opening, the crouch and the clone crouching over a downed player, its stand-off kept clear of the downed head, and that the guard recordings are current).

`node game/client/tools/swing-keys.mjs check` measures every swing against the figures in `game/client/tools/swing-metrics.mjs` and exits 1 if one fails: the sword's five keyed swings (standing, aimed level); the fists' variants for both arms, light and heavy, aimed level and 0.4 rad up and down, uncharged and charged; the spear's thrusts and the dagger's stabs, light and heavy, aimed low, level and high, uncharged and charged, as the server judges them (and the spear's lead hand). `node game/client/tools/swing-keys.mjs search <slash|sweep|backhand|stab|lunge> [iterations] [seed.json]` finds new sword keys after a change to the body or the joint limits; the fists have `search fists:<straight|hook|hammer> [iterations]`. The spear's thrusts and the dagger's stabs are not keyed: each is a straight (or, for a hook, curved) path of the palm with the weapon held one way, the arm solved along it; `spear-path <low|level|high> [iterations]` searches a spear path, and `spear-refs` and `dagger-refs` print the reference arms the solve starts from. The mace and morning star use the sword's keys.

## Layout

- `crates/paperdoll/`: Rust port of the paper-doll/v3 kernel, and its tests.
- `crates/kit/`: HTTP, WebSocket and serve loop, lifted from blocks.
- `game/`: the server binary (`src/`: schema, bodies, tuning, sessions) and the browser code (`client/`, embedded at build time). `tests/` holds server tests.
- `docs/`: the design and the stage plans.
- `.reference/`: git-ignored clones of fold3, paperdoll and two other repositories.
- `data/`: git-ignored fold3 store (`data/arena`).
- `target/`: git-ignored build output.
- `.superpowers/`: git-ignored working notes for the build.

## Design

- Design: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`
- Stage 1 plan: `docs/superpowers/plans/2026-11-12-stage-1-arena-and-body.md`
- Stage 2A plan: `docs/superpowers/plans/2026-11-12-stage-2a-first-cut.md` (what changed while building it is in section 15 of the design)
- Stage 2B-1 design: `docs/superpowers/specs/2026-11-12-stage-2b1-severing-design.md`
- Stage 2B-1 plan: `docs/superpowers/plans/2026-11-12-stage-2b1-severing.md` (what changed while building it is in section 16 of the design)
- Stage 2B-2 design: `docs/superpowers/specs/2026-11-13-stage-2b2-weapons-design.md`
- Stage 2B-2 plan: `docs/superpowers/plans/2026-11-13-stage-2b2-weapons.md` (what changed while building it, the calibration as measured, and what is known and left, is in section 17 of the design)
- Overhead camera design: `docs/superpowers/specs/2026-11-13-overhead-camera-design.md`
- Overhead camera plan: `docs/superpowers/plans/2026-11-13-overhead-camera.md` (what was built, the figures measured, and what is known and left, is in section 18 of the design)
- Eyes and blindness design: `docs/superpowers/specs/2026-11-13-eyes-and-blindness-design.md`
- Eyes and blindness plan: `docs/superpowers/plans/2026-11-13-eyes-and-blindness.md` (what was built, the figures measured, the heavier blood built alongside, and what is left for the owner to judge, is in section 19 of the design)
