# Sound audit: every event against the sound it plays

Read-only audit of `main` (generation 34). Method: every sound in the game goes through
`Sound.play` in `game/client/main.js` (no other client file calls `Sound.` or `SoundEvents.`
except `sound.js` itself). The complete list of call sites is:

- `noiseAt(...)` (main.js:6805, which also feeds the clone's ears and the blind outlines):
  lines 2064, 2072 (a round meets the place), 2399, 2410 (player gun), 3387 (torch lit),
  3591 (clash), 3622 (live/flail blow), 3680 (melee blow), 3911 (body falls), 5593 (clone
  gun), 6786, 6790 (rack take/put), 6817 (gasp), 6829 (footfalls), 7810 (Q stow/draw),
  8481, 8740 (swing begun), 8796 (loose pieces land).
- Straight `Sound.play`: 4491 (weapon meets wall/floor, as a scrape), 6863 (swing let go),
  6975 (hearBlow), 7009 (speak: every voice), 7050 (hearClash), 7126/7149 (drips), 7158
  (lodged blade withdrawn), 7185 (rustle), 7198 (tip scrape), 7219 (heartbeat).

Anything not reached from those lines is SILENT. Line numbers are main.js unless said.

## Totals

| Mark | Rows |
|---|---|
| SOUNDED | 37 |
| PARTIAL | 34 |
| SILENT | 102 |
| Total | 173 |

After the sound pass (slices 1-6, 2026-12-08): every row is marked.

| Mark | Rows |
|---|---|
| SOUNDED (sounded at the audit, or FIXED by a slice) | 169 |
| LEFT, with its reason (a pack sinking, bleeding after the run, blood in the eyes, a crosshair tick) | 4 |
| Total | 173 (and 2 n/a rows, not counted) |

## The 15 most noticeable silent gaps in play (ranked)

1. **Arrows, bullets and thrown things striking a body.** `bowShot` (2086) sends `shot`, and its
   reply handler `shot(msg)` (3634) plays nothing: no impact, no flesh, and **no cry from the
   struck body** (cries come only from `hearBlow`). Every ranged hit is silent. **FIXED slice 2.**
2. **The bow: nock, draw creak, loose (string twang), and the crossbow's span and loose.**
   `nock 1` at 1941, `Bow.loosed` at 1964 (player) and 5564 (clone): no sound. **FIXED slice 2.**
3. **Arrows and thrown things hitting the place** (walls, floor, timber, stone): `bowFly`
   2025-2033 sends `meets`/`land`, plays nothing. **FIXED slice 2.**
4. **Throwing: wind-up, release, flight, impact** (`throwWindUp` 2550, `throwLaunch` 2575). **FIXED slice 2.**
5. **Blows on armour and plate**: `sound.js blow()` ignores `tissue.armor`; a blow that only
   meets plate is a light `graze` (or a flesh squelch for dents). No clang, no dent, no
   strap tearing, no piece knocked loose. **FIXED slice 3.**
6. **The arena breaking and falling**: blocks broken, pieces falling (`fallingFrame` 3148) and
   landing (`pieceLands` 3167, crushing a body): silent. **FIXED slices 4 and 5** (`break`, held `rush`, `rubble`; `crush`).
7. **Water**: wading, swimming, splashing in, going under, drowning: silent (steps sound as
   on dry stone). **FIXED slices 4 and 5** (steps by depth; held `swim`, `splash`, a gasp coming up).
8. **Fire**: torches, burning bodies, oil, smoke, being aflame: silent (lighting a torch is a
   swap click). **FIXED slice 5** (`fire`; held `blaze`, `flame`).
9. **Mechanisms**: gates, ropes, the chandelier and cage pendulums, traps (`Mech.step` 785):
   silent. **FIXED slice 5** (held `works`; `mech` start and stop).
10. **The ladder**: portcullis gates rising/falling, the bell, the bout's start, the reprieve,
    the spared opponent walking out: silent. **FIXED slices 5 and 6** (the gates' `works`; `bell`, `terminal`).
11. **Bodies landing**: a living ragdoll hitting the floor (the `fall` sound plays when caps
    change, not when it lands), bodies on bodies, height falls (a landing step only, with
    no height in it). **FIXED slice 4.**
12. **Gun reload, chambering and bullet impacts' matter**: reload (2430-2445) silent; a round
    on stone/timber/earth plays the fleshy `plainBlow` (its `material` is dropped by
    `mat()`, `ricochet` ignored); bone fragments silent. **FIXED slices 1 and 2.**
13. **The clone's handling**: its rack takes, stows, draws, pulls, armour, bandages: silent
    (all swap noises are `PLAYER`-only). **Takes, stows, draws, puts FIXED slice 3**; armour
    and bandages are slices 4 and 6.
14. **Weapon damage**: a blade snapping, chips, the whetstone (U) and the anvil (E): silent.
    **FIXED slice 3.**
15. **Pulling an arrow out** (E, `pullFrame` 2225) and **bandaging** (`wrapState`): long,
    deliberate actions with no sound. **The pull FIXED slice 2**; **bandaging FIXED slice 4**.

## Movement

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Walk step | footfallNoise 6820 → noiseAt step 6829 | step: stone scuff + heel thump | foot, speed, limp, weight | SOUNDED |
| Run step | same | step: harder, brighter | running, speed | SOUNDED |
| Dash | stepFacts `dashing`; rustle cause dash (7180) | heavier step + cloth rustle | dash start | SOUNDED |
| Jump take-off | Move / player.ground (not raised) | NONE | airAt, velocity | SILENT; FIXED slice 6 (`jump`: the push-off by load and armour, both bodies) |
| Landing from a jump | stepFacts `landing` (LANDING_MS) | step with landing layer | weight only; no drop height | PARTIAL; FIXED slice 4 (a drop past a step: `land` by its height) |
| Fall from height (Fall.line, `landed` 510) | landed() sends `fall` line | NONE beyond the landing step | drop (mm), feet, give | PARTIAL; FIXED slice 4 (`land` by the drop: on the feet a stamp, the knees folding) |
| Crouch / rise from crouch | playerCrouch.drop | NONE (crouched steps lower) | drop | SILENT; FIXED slice 6 (`crouch`: cloth folding or unfolding, the armour shifting) |
| Going down at will / lying | pose.posture change → rustle 7180 | rustle (posture) | posture to | PARTIAL; FIXED slice 4 (`move` down) |
| Crawling | footfallNoise silent while `pose.down` | NONE | Down state | SILENT; FIXED slice 4 (`move` crawl, each pull) |
| Rolling | Down.rolling (636) | NONE (maybe a posture rustle) | roll | SILENT; FIXED slice 4 (`move` roll) |
| Rising | posture rustle | rustle | posture | PARTIAL; FIXED slice 4 (`move` rise) |
| Quick turn | moving() 7176 | rustle (turn) | turn rate | SOUNDED |
| Limp / dragged foot | stepFacts limp | step drag scuff | leg | SOUNDED |
| Knocked back by a parry / guard push (Guard.shove 6401) | no raise | NONE | push distance | SILENT; FIXED slice 3 (`shove`: a blow pushing a guard back, a parry's throw) |
| Slipping on ice | Move ice slide (not raised) | NONE | slide | SILENT; FIXED slice 5 (`slip`; held `skid`) |

## Melee

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Swing begun (wind-up) | noiseAt swing 8481 / 8740 | soft low stir | weapon, heavy, held, charge | SOUNDED |
| Swing let go | swingLoosed 6858 | whoosh by heavy/charge only | weapon, windup, charge (length/weight not used) | PARTIAL; FIXED slice 3 (whoosh by length, weight, style, speed) |
| Swings by weapon kind (dagger vs colossal sword vs spear thrust) | same | same whoosh for all | weapon row (length, weight, style) available | PARTIAL; FIXED slice 3 (dagger flick, sword hiss, great weapon rush, thrust push, fist whiff, flail whirr) |
| Charge held (build-up) | Attack.charge | NONE after the wind-up stir | charge 0..1 | SILENT; FIXED slice 6 (held `charge`: the grip's creaks, the arm's strain, a held breath, steel trembling at full) |
| Effort grunt | swingLoosed → speak 6866 | voice effort | wind, charge | SOUNDED |
| Blow on flesh | struck 3641 → awaitBlow/hearBlow 6950 | blow: tissue-layered tear | tissue tally, momentum, material, weight | SOUNDED |
| Blow through bone | hearBlow | bone crack/crunch layer | bone, crushedBone | SOUNDED |
| Severing | hearBlow | four-stage sever layer | piece share, part | SOUNDED |
| Blade lodged / pulled out | blowLayers 6985; lodgedDue 7152 | dull stop; withdraw drag | depth, bone, material | SOUNDED |
| Blow on armour / plate | hearBlow | graze or flesh squelch: `tissue.armor` unused | armor count, material | PARTIAL; FIXED slice 3 (plate clang, dent, glance by thickness; mail crunch; cloth muffled) |
| Blow on shield / weapon (clash) | clash 3552 → hearClash 7049 | clash: materials, shield boom | items, momentum, outcome | SOUNDED |
| Guard holds / beaten | clash outcome guarded / beaten | clash, duller / heavier | taken, beaten | SOUNDED |
| Parry | clash outcome parried | brighter clash | parry | SOUNDED |
| Guard raised / lowered | Guard state (not raised) | NONE | hand, item | SILENT; FIXED slice 6 (`gear` guard-up / guard-down by the item: a shield's strap and knock, steel's ring) |
| Bitten into a wooden shield | clash `bite` | lowpass bite layer | bite | SOUNDED |
| Live contact (held blade pushed into a body) | blowOf 3616 | blow (as a swing's) | as melee | SOUNDED |
| Finishing blow on a downed body | struck | ordinary blow | as melee | PARTIAL (no distinct weight; not checked); FIXED slice 3 (a floor thud by its momentum and weight) |
| Stomp | fists swing while crouched (4288) | blow with padding/flesh material | as melee | SOUNDED; FIXED slice 3 (a heel stamp under it) |
| Shove / blow after a shove | (not raised) | NONE | push | SILENT; FIXED slice 3 (`shove`: feet skidding by the distance) |
| Weapon meets wall or floor | swingWall 4693 → wallHeard 4488 | a scrape | speed, surface, material | PARTIAL (an impact played as a scrape); FIXED slice 3 (`impact` by matter and the weapon's own; a scrape only when it slides) |
| Point sticks in timber / earth | swingWall 4709 | NONE beyond the scrape | matter, depth | SILENT; FIXED slice 3 (the impact's quiver) |
| Pulling a stuck weapon free | startPull 4494 / stuckFrame | NONE | pull ms | SILENT; FIXED slice 6 (`wrench`: the haft's creak, the matter giving, a pop, the ring) |
| Tip scraping stone | moving() 7198 | scrape by material | speed, surface | SOUNDED |
| Flail spin (held) | held swing | wind-up stir only | spin speed (Flail state) | PARTIAL; FIXED slice 3 (held `flail`: a whirr per turn rising with the head's speed) |
| Flail chain rattle / head swinging | Flail.frame 5163 | NONE | chain sim state | SILENT; FIXED slice 3 (held `flail`: link clicks by the head's speed) |
| Flail head blow | flailed 3611 → blowOf | blow | head mass, speed | SOUNDED |
| Flail wrap on blade / shield rim | server flail.rs wrapped_units | (not checked: possibly heard as a blow or clash) | wrap | SILENT (not checked); FIXED slice 3 (`chain` wrap, from the chain's pivots) |
| Flail head thrown (released spin) | Flail | NONE | speed | SILENT; SOUNDED by slice 3 (the let-go is the swing's: a flail's whirr whoosh; the held `flail` goes on through its release) |
| Clone's test strike reply | struck isTest 3645 | NONE (correct: not a blow) | n/a | n/a, not counted |

## Weapon damage

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Thin blade snaps | server; pieces new | only the blow/clash of the strike | piece, material | SILENT; FIXED slice 3 (`damage` snap, from the item's voxels) |
| Chips / bone marks on an edge | Paint (stains/marks) | NONE | where, how much | SILENT; FIXED slice 3 (`damage` chip, bone) |
| Stone scuffs | scuffAt 3086 | the wall scrape only | block, face | PARTIAL; FIXED slice 3 (`damage` stone, with the impact) |
| Debris falling where it broke | pieces ITEM → drop 8796 | drop clatter by material (not checked that debris is an ITEM piece) | weight, material | PARTIAL (not checked); SOUNDED (debris is a Pieces ITEM, `floorItems`: its landing is the drop's clatter by material) |
| Whetstone (U) | hone (6615) | NONE | duration, material | SILENT; FIXED slice 3 (held `hone` strokes) |
| Anvil (E) | anvilAt 6619 | NONE | hammering | SILENT; FIXED slice 3 (`anvil` hammer blows, a last one) |
| Taking up a broken-off end | rack take path | swap take, if through Rack (not checked) | item | PARTIAL (not checked); FIXED slice 3 (its voxels' material) |

## Armour

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Putting on / taking off (straps) | strapState 1639, strip/wear 7511 | NONE | kind, time per kind | SILENT; FIXED slice 6 (held `handle` strap by the piece's suit and the strap's time, both bodies; a last cinch and buckle) |
| Loose pair in one drag | doll drag | NONE | items | SILENT; FIXED slice 6 (the same strap: one held `handle` for the drag's time) |
| Piece knocked loose (straps cut) | floor frame shedBy 3490 | NONE | piece, material | SILENT; FIXED slice 3 (`shed`: strap tearing, buckle) |
| Shed piece hitting the floor | shedBy (not a Pieces ITEM) | NONE | weight | SILENT; FIXED slice 3 (`shed`'s clatter by plate, mail, cloth) |
| Pry (automaton plate, E) | pry 6511 | NONE | progress | SILENT; FIXED slice 6 (held `pry`: the lever's grind, the plate groaning, rivets popping; done, a pop; it falls as `shed`) |
| Taking from the stand (E) | stand mannequins 6482 | NONE | piece | SILENT; FIXED slice 6 (`gear` don: a piece put on at once, by its suit) |
| Stand refilling | server, armour.refill_ms | NONE | place | SILENT; FIXED slice 6 (`gear` refill at the stand, by the piece's suit; where the stand was drawn) |
| Clone dressing | Gear/Dress 7999 | NONE | piece | SILENT; FIXED slice 6 (`gear` don, as the stand's: the same code) |
| Armour's weight in steps | stepWeight | not counted in weight | burden | PARTIAL; FIXED slice 4 (the steps' `load` and `armour`) |

## Inventory

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Rack take (E) | swapFrame 6786 | swap take: click + knock by material | item, material, weight | SOUNDED |
| Rack put | 6790 | swap put | item | SOUNDED |
| Q stow / draw (hip, back) | sheatheSent 7810 | swap stow/draw scrape | item, material | SOUNDED; slice 3: heard with the server's answer, by place |
| Hip vs back vs pouch | same | same sound for every place | place known | PARTIAL; FIXED slice 3 (hip, back, pouch, pack each its own) |
| TAB drags (hands ↔ hip/back/pouch) | doll drags | NONE | item, from, to | SILENT; FIXED slice 3 for moves between hands and hip, back, pouch, pack (the interface's own sounds: slice 6) |
| Pack on (2 s) / off / drop | TAB | NONE | pack | SILENT; FIXED slice 6 (held `handle` buckle for its 2 s; `gear` pack-on / pack-off; a drop is the drop's clatter) |
| Reaching into / out of the pack (1.5 s) | TAB | NONE | item | SILENT; FIXED slice 6 (held `handle` rummage for 1.5 s; slice 3's stow or draw at the pack after) |
| Quiver on / off / drop | TAB | NONE | arrows in it | SILENT; FIXED slice 6 (`gear` quiver-on / quiver-off: straps, a buckle, the shafts rattling; a drop is the drop's) |
| Looting from the floor | TAB drag | NONE | item | SILENT; FIXED slices 3 and 6 (a weapon taken up is a take; the drag's own sounds are the interface's: pick, place, refuse) |
| Weapon dropped from a hand | pieces ITEM land 8796 | drop clatter by material | weight, material, shield | SOUNDED |
| Clone's takes, puts, stows, draws | clone loadout | NONE (swap noise is PLAYER-only) | item | SILENT; FIXED slice 3 (`handlingHeard`, both bodies) |
| Clone sheds a pack sinking | clone | NONE | pack | SILENT; LEFT (the pack let go is a loose piece: its splash and its drop are heard, slice 5; sinking has nothing of its own) |
| Torch lit (`lit` 3384) | noiseAt swap take | a swap click | what (torch) | PARTIAL; FIXED slice 5 (`fire` light: the head catching; carried, a held `flame`) |

## Ranged

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Arrow drawn from the quiver / nock | bowInput 1941 (`nock 1`) | NONE | bow, arrow | SILENT; FIXED slice 2 (`bow` nock: shafts rattling, the nock's snap) |
| Bow draw (string creak) | bowWind 1972 | NONE | share, draw_pm | SILENT; FIXED slice 2 (held `draw`: creak grains by the draw's speed, share and weight) |
| Holding a draw, shaking | bowWind | NONE (wind spent silently) | share, wind | SILENT; FIXED slice 2 (held `draw`: faint creaks while held at its most) |
| Let down | bowLetDown 1857 | NONE | | SILENT; FIXED slice 2 (`bow` letdown) |
| Loose (string twang) | Bow.loosed 1964 / clone 5564 | NONE | share, bow row | SILENT; FIXED slice 2 (`bow` loose: slap, limbs, air, the string's ring) |
| Longbow loose | same | NONE | heavier draw | SILENT; FIXED slice 2 (lower, longer ring) |
| Crossbow spanning | bowDraw.spanned 1948 | NONE | | SILENT; FIXED slice 2 (held `draw` spanning: ratchet and strain; `bow` latch) |
| Crossbow loose | same as loose | NONE | | SILENT; FIXED slice 2 (a hard snap and the lock's clank) |
| Arrow in flight | bowFly 1978 | NONE | speed | SILENT; FIXED slice 2 (`whiz` passing within 2.5 m of the listener or the clone) |
| Arrow hits flesh | bowShot 2086 → `shot` reply 3634 | NONE, and no cry | pieces, strike reply (could be routed through awaitBlow) | SILENT; FIXED slice 2 (through awaitBlow/hearBlow: heard by what it did; the struck body cries) |
| Arrow hits plate (skids / through) | shot reply | NONE | server's skid | SILENT; FIXED slice 2 (a glancing ring or a clang, by the body's armour: most of its cells) |
| Arrow hits a shield | weaponTouch in bowFly | NONE (no clash frame from shot.rs) | shield, board | SILENT; FIXED slice 2 (`missile` on the met item: wood knock and quiver, metal ring) |
| Arrow hits wood / stone / floor | bowFly 2025 (`meets`, `land`) | NONE | block material, normal | SILENT; FIXED slice 2 (`missile`: timber thunk and quiver, earth thud, stone crack and clatter) |
| Arrow in water | Water.flight | NONE | | SILENT; FIXED slice 2 (`missile` water: a splash and a plop) |
| Pulling an arrow (E) | pullFrame 2225 | NONE | depth, torn | SILENT; FIXED slice 2 (held `pulling`; `pull` done: a tear by depth, bone, a cry) |
| Fetching an arrow from the floor | fetchNear 2247 | NONE | | SILENT; FIXED slice 6 (`gear` fetch: the shaft's tick lifted, slid in among the others; both bodies, from the `fetch` line) |
| Throw wind-up | throwWindUp 2550 | NONE | body, hand | SILENT; FIXED slice 2 (held `windup`: cloth and breath) |
| Throw release | throwLaunch 2575 | NONE | share, item | SILENT; FIXED slice 2 (`throw` release by weight, and the effort voice) |
| Thrown thing in flight (knife spin, javelin) | throw flight | NONE | item, spin | SILENT; FIXED slice 2 (held `fly`: a whirr by spin, a hiss point first) |
| Thrown thing hits body | shot reply | NONE | | SILENT; FIXED slice 2 (as an arrow's, and a cry) |
| Thrown thing hits place | land | NONE | material | SILENT; FIXED slice 2 (`missile`: stuck a thunk, else a knock by its own material; the drop's clatter after) |
| Pistol / revolver / rifle shot | gunInput 2410, clone 5593 | shot: crack, boom, tail | muzzle speed only (gun kind not used) | PARTIAL; FIXED slice 2 (row facts: energy, barrel, two hands, auto; the action's clack, a case) |
| Dry fire | 2399 | shot empty: click | | SOUNDED |
| Reload (start, each round, done) | gunReloadFrame 2424 | NONE | rounds loaded/spare, ms | SILENT; FIXED slice 2 (`reload` by feed: magazine, rifle, cylinder; held `loading` per round) |
| Cycling / revolver cylinder / bolt | gunReadyAt | NONE | cycle_ms | SILENT; FIXED slice 2 (a clack in the shot; the reload's slide or bolt) |
| Bullet hits flesh | shot reply 3634 | NONE, no cry | | SILENT; FIXED slice 2 (as an arrow's, and a cry) |
| Bullet through plate | shot reply | NONE | | SILENT; FIXED slice 2 (clang by the armour) |
| Bullet hits stone / timber / earth | roundMeets 2072 | plainBlow (fleshy thud): material dropped by `mat()` | kind stone/timber/earth, energy | PARTIAL; FIXED slice 1 (`strike`: stone crack, timber thunk, earth thud) |
| Ricochet | roundMeets 2064 | same plainBlow; `ricochet` ignored | new velocity | PARTIAL; FIXED slice 1 (stone crack and a whine) |
| Plank penetration | roundMeets through | one plainBlow | exit | PARTIAL; FIXED slice 2 (splinters out the far side) |
| Bone fragments / exit spray | gunExit 2513 | NONE | | SILENT; FIXED slice 2 (fragments' clicks with a round through bone) |
| Bullet whizz past the listener | flight | NONE | | SILENT; FIXED slice 2 (`whiz`: a snap faster than sound, a whine) |
| Clone's bow / throws | 5564 etc. | NONE | | SILENT; FIXED slice 2 (the same code: its lines and loose go through the same calls) |

## Body

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Pain cry when struck (melee) | hearBlow → speak 6981 | voice hit; scream when maimed | intensity, hurt, pain | SOUNDED |
| Cry when a piece comes off | speak severed | scream | | SOUNDED |
| Cry when shot / hit by an arrow or thrown thing | never raised | NONE | | SILENT; FIXED slice 2 (hearBlow's cry) |
| Gasp | breathNoise 6817 | breath: rush of air | | SOUNDED |
| Laboured breathing | voicesDue 7234 | voice pant | effort, phase | SOUNDED |
| Heartbeat (own) | ownBody 7219 | heartbeat lub-dub, rising bpm | strain | SOUNDED |
| Hearing muffled when hurt / out | setMuffle 7213 | low-pass mix | strain, state | SOUNDED |
| Blood drips after a deep cut | dripLanded 7123, dripsDue 7146 | drip ticks | size, surface | SOUNDED |
| Bleeding over time (after the run ends), blood pouring, artery | Blood module | NONE after BLEED_MS | blood pm | PARTIAL; LEFT (drips are heard where the blood lands while it lands; a pour or an artery's spurt is its drips, by size: nothing more of its own) |
| Bandaging (wrap) | wrapState 1626 | NONE | wound, time | SILENT; FIXED slice 4 (held `wrap`, both bodies) |
| Retching / vomit | Organs.retching 907 | NONE | waves | SILENT; FIXED slice 6 (`retch` per wave: a choked heave in its own throat, what comes up splattering) |
| Lung hit / not breathing | organs frame | NONE (no wheeze, gurgle) | not breathed ms | SILENT; FIXED slice 6 (held `wheeze` while breathless: a whistling pull, a wet crackle or a rattle out) |
| Ribs / skull breaking | breaks frame 3499 | only the strike's bone layer | part, level | PARTIAL; FIXED slice 4 (`crack`) |
| Going unconscious | showCaps 3911 fall unconscious | fall, limp settle | cause | SOUNDED |
| Waking up | caps change | NONE | | SILENT; FIXED slice 6 (a gasp, `breath`, as its caps come back from unconscious) |
| Death by cause | awaitDeath 3908 → deathOf | cut-off cry, rattle, silence (brain) | cause, aware | SOUNDED |
| Death by bleeding out / drowning / fire | deathOf | rattle (cause unknown) | cause | PARTIAL; FIXED slice 4 (bled, drowned, smoke, burning) |
| Pleading clone | voicesDue pleadDue | whimper / shiver | plead weight | SOUNDED |
| Blood in eyes / blinded | Sight | NONE | | SILENT; LEFT (a sight, not a sound: blinded, the world's sounds show as outlines, Noise) |
| Body going down (legless) | fall legless | knees then body | | SOUNDED |

## Creatures

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Woman's voice | speak 7009 | speaker player/clone throat; no woman's throat | kindOf, formOf | PARTIAL; FIXED slice 4 (her own throat) |
| Orc voice | speak | the clone's throat | kind | PARTIAL; FIXED slice 4 |
| Undead: oozing, voice | speak / oozeOf 944 | human cries; ooze NONE | kind, ooze | PARTIAL; FIXED slice 4 (wet groans, gurgles; ooze drips) |
| Undead: blows | hearBlow | flesh blow (no dry/rotten difference) | kind | PARTIAL; FIXED slice 4 (a thick squelch) |
| Skeleton: blows on bare bone | hearBlow | bone layer (reasonable) | | PARTIAL; SOUNDED (the bone layer, and slice 4's frame rattle as it is hit) |
| Skeleton: rattle while moving, voice | speak | human voice (not checked whether suppressed) | kind | PARTIAL (not checked); FIXED slice 4 (no voice; held frame rattle, bone taps) |
| Automaton: blows on its shell | hearBlow | flesh/graze recipes, no metal | kind, armor tissue | PARTIAL; FIXED slice 3 (its armour tissue heard as plate) |
| Automaton: oil leaking, jams, servos | Creature.slowOf 919 | NONE | oil, jam | SILENT; FIXED slice 4 (oil hiss and spit, oil drips, held ticking and grinding by its jam) |
| Automaton: plate pried / knocked off | pry 6511 | NONE | | SILENT; FIXED slices 3 and 6 (held `pry`; a piece knocked loose is `shed`) |
| Automaton: voice / death | speak | human cries (not checked whether suppressed) | | PARTIAL (not checked); FIXED slice 4 (no voice; servos, clanks, winding down) |

## The arena and hazards

| Event | Where raised | Sound today | Facts at the call site | Mark |
|---|---|---|---|---|
| Block broken by a weapon | placeChanged 3105 | NONE | block, material, level | SILENT; FIXED slice 5 (`break` by matter: stone cracks, timber splinters; burnt through a crumble) |
| Pieces falling | fallingFrame 3148 | NONE | size, drop | SILENT; FIXED slice 5 (held `rush` for a large piece) |
| Pieces landing / rubble | fallingFrame landed | NONE | ids, height | SILENT; FIXED slice 5 (`rubble` by mass, drop and matter, settling after; into water a `splash`) |
| A piece crushing a body | pieceLands 3167 | NONE (any blow only if a strike reply comes; not checked) | body, block | SILENT; FIXED slice 4 (`crush`) |
| Spikes | server harms | (not checked) | | SILENT (not checked); FIXED slice 6 (a landing on spikes is a `land` on spikes: the iron points knocking, wet punctures; the harm is the server's, its reply carries no sound) |
| Gates (mechanism) | Mech.step 785 | NONE | motion | SILENT; FIXED slice 5 (held `works` slide: grind, chains; `mech` start, stop) |
| Ropes / pulleys | Mech | NONE | | SILENT; FIXED slice 5 (`works`: the windlass's knocks, a rope's groan, a wheel's paddles) |
| Chandelier / cage pendulums swinging and striking | Mech | NONE | | SILENT; FIXED slice 5 (`works` swing: air, a creak or clink at each end); striking a body is the server's harm (not checked) |
| Traps | Mech | NONE | | SILENT; FIXED slice 5 (the trap's hinge, the weight let fall: rush and crash) |
| Wading | Water.body 565 | ordinary steps | depth | PARTIAL; FIXED slice 4 (steps splash by depth; water's own is slice 5) |
| Swimming | player.swim | NONE | | SILENT; FIXED slice 5 (held `swim`: strokes; wading's wash) |
| Splash in (falling or stepping into water) | water | NONE | speed | SILENT; FIXED slice 5 (`splash` by mass and speed: bodies, pieces, items, matter) |
| Going under / drowning | `wet` line 608 | NONE | under, drowning | SILENT; FIXED slice 5 (`swim` under and drown: bubbles, a choked heave; a gasp coming up) |
| Ice: slipping, sliding, landing on ice | Move slide | NONE | slide | SILENT; FIXED slice 5 (`slip`; held `skid`); a landing on ice is the ordinary landing |
| Fire: burning blocks, torches | Fire.set 3374 | NONE | what burns | SILENT; FIXED slice 5 (held `blaze` per fire by size, `flame` per lit thing; `fire` catch, out, hiss) |
| Fire: body aflame, rolling it out | Fire.aflame 627 | NONE | | SILENT; FIXED slice 5 (`fire` catch; held `blaze` by how much burns; out or hiss) |
| Oil, smoke | Fire | NONE | | SILENT; FIXED slice 5 (oil spilt, its flare; smoke is heard as its fire, by design) |
| Heating a blade (hold E) | lit 3384 | swap click | | PARTIAL; FIXED slice 5 (held `flame` kindle while E is held; `fire` light hot; a hot blade ticks) |
| Hung things falling (cut ropes) | place changes | NONE | | SILENT; FIXED slice 5 (as falling pieces: `rush`, `rubble`) |
| Ambience (room tone, wind, the field) | none | NONE | place | SILENT; FIXED slice 1 (the beds) |
| Corpse landing | pieces BODY → drop → fall(dead) 8796 | fall, slightly lighter | | SOUNDED |
| Severed limb landing | pieces part → drop | slap / thud by weight | weight | SOUNDED |
| Living ragdoll hitting the floor | Ragdoll 6162 | NONE (fall sound plays on caps, not on contact) | contact speed | PARTIAL; FIXED slice 4 (the fall heard at the contact, by speed; later contacts `land`) |
| Body landing on a body | Pieces / Ragdoll | NONE | | SILENT; FIXED slice 4 |
| Ragdoll in water | ragWater 556 | NONE | | SILENT; FIXED slice 5 (its middle going in is a `splash`; a corpse's drop under water is not a dry clatter); floating about is silent |

## The ladder (project 9)

| Event | Where raised | Sound today | Facts | Mark |
|---|---|---|---|---|
| Portcullis gates opening / shutting | ladder 1243, mech | NONE | gate state | SILENT; FIXED slice 5 (held `works` slide, `mech` start and stop: the same mechanism code) |
| The bell rung (E) | ladder | NONE | | SILENT; FIXED slice 6 (`bell` ring, 40 m: your gate lowering after a win) |
| A bout beginning | ladder state | NONE | rung | SILENT; FIXED slice 6 (`bell` start: two strokes as the opponent's gate shuts behind it) |
| The reprieve | ladder | NONE | | SILENT; FIXED slice 6 (`bell` reprieve, one soft stroke as your gate rises; your body re-forming, `terminal` reform) |
| The terminal open / bank points / re-form | Terminal 1034 | NONE | bank | SILENT; FIXED slice 6 (`terminal` open, bank, spend, reform; its panel's clicks are the interface's) |
| Mercy: opponent yields, walks out | ladder `spared` | NONE (whimpers before) | | SILENT; FIXED slices 5 and 6 (its weapons dropped, its steps and its gate rising: the drops, steps and gate already sound; nothing more of its own) |
| A spared opponent returns | ladder note 3337 | NONE | | SILENT; FIXED slices 5 and 6 (its gate rising, then the bout's start: the bell's two strokes) |
| Run report / death screen | death 3524 | NONE | | SILENT; FIXED slice 6 (interface: the death screen's toll; the report opens and closes) |

## UI and other pages

| Event | Where raised | Sound today | Facts | Mark |
|---|---|---|---|---|
| Chooser (choose a body) | openChooser 997 | NONE | | SILENT; FIXED slice 6 (interface: open, close, a click per step, confirm on a pick, refuse when a key does nothing) |
| Tuning panel, menus | panel | NONE | | SILENT; FIXED slice 6 (interface: the panel opens and closes, buttons click, an entered value confirms; TAB opens, closes, picks up, places, refuses) |
| Crosshair hit tick | hitTickAt 2087 | NONE | | SILENT; LEFT (a hit is heard as the missile's blow and the cry, slice 2; an interface tick would be a hit indicator, which the game has none of) |
| Aim / zoom (F) | aimWanted 1897 | NONE | | SILENT; FIXED slice 6 (`gear` aim: a rustle and the grip's creak as it comes up; the player's) |
| Mute / volume | Sound control, M | n/a; slice 1: an interface slider beside it, M mutes both | | n/a |
| Weapon lab page `/lab` | lab.js (page.rs 109 does not load sound.js) | NONE at all | | SILENT; FIXED slice 6 (the page loads sound-events.js and sound.js; the bench's strike heard by its result: a blow on the body or armour, an impact on stone or the post) |

## How sound.js synthesises (structure and limits)

- **Size**: sound.js 1,070 lines, sound-events.js 807 lines. One function per kind
  (15 kinds), plus a large voice section (`vocal`, `utter`, `scream`, `shaped`, `breathe`).
- **Tools**: one shared 2 s white-noise buffer played through biquad filters
  (`noise`: bandpass/lowpass/highpass with frequency glides); `tone` (a single
  oscillator with a pitch glide); `ring` (n inharmonic sine partials with decay, for metal);
  `clicks` (grain trains); `tear` (wet noise grains); a formant voice (`vocal`: oscillator
  glottal source + vowel filters, vibrato, jitter, AM). Everything is randomised a little
  (`vary`).
- **Space**: per sound a low-pass by distance and by being behind, a `StereoPannerNode`
  (left/right only, no HRTF, no height), gain by distance (SoundEvents.place); one shared
  convolver with a synthesised 0.7 s stone-room impulse (same room everywhere: the open
  field, water and the ring sound alike). A master compressor as limiter, and a
  global muffle low-pass for the hurt listener.
- **Volume**: one master volume and mute (M), kept in localStorage. No per-category mixes.
- **Limits a big pass would hit**:
  - No samples: no loading of audio files at all; every new sound is a recipe.
  - Fire-and-forget only: every sound is a one-shot with a fixed envelope. **No loops,
    no sustained or controllable sounds** (a draw creak that follows the draw, a flail's
    spin rising with speed, burning, water, mechanisms, wind, ambience would all need a
    looping-voice API with update/stop).
  - **32 voices**, dropped (not stolen) past that; background kinds stop at 24. A big
    pass with ambience and loops would need priorities and voice stealing.
  - No music, no UI sound bus, no per-place acoustics (one room impulse).
  - Kinds are a closed list (`KINDS` in both files; `MATERIALS` filter drops anything else,
    which is why "stone"/"timber"/"earth" from `roundMeets` arrive as null).
  - Voices know only `player` / `clone` throats; no creature kinds.
  - Facts must reach a call site in main.js (8,962 lines); ranged hits never pass through
    `awaitBlow`/`hearBlow`, so they get neither a blow nor a cry.
  - Not loaded on `/lab`.
