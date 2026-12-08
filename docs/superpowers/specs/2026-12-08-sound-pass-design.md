# The sound pass: everything heard

**Status:** approved by the owner 2026-12-08 ("I approve").

Backlog project 1 (Sound), the pass the owner asked for on 2026-12-07 ("a
lot of the new weapons/systems we've implemented don't have an associated
sound") and started on 2026-12-08, after playing everything: "assess -all-
of the mainline feature development, and ensure that all new actions and
dynamics have associated sound design". Builds on the first sound design
(`2026-11-17-sound-design.md`): two layers, a description of each event in
plain facts (`game/client/sound-events.js`) and a voice that synthesises it
(`game/client/sound.js`).

The audit this design starts from, every event against the sound it plays
today: `docs/backlog/2026-12-08-sound-audit.md` (173 events: 37 sounded,
34 partial, 102 silent).

Lines marked **(owner)** are the owner's answers. **(call)** marks the
designer's choices, for the owner to check. The rest is left to the
builder.

## 1. The owner's answers

| # | Question | Answer (owner, 2026-12-08) |
|---|---|---|
| 1 | What the pass is | **A**: fill every gap, silent and partial, in today's synthesised voice; no audio files |
| 2 | Does the clone hear the new sounds | **A**: all of them go through `noiseAt`, the one place noises are raised; the clone hears what you hear (the 1:1 rule) |
| 3 | The creatures' voices | **A**: a voice per kind: the orc deeper and rougher; the undead wet groans, no pain cries; the skeleton no voice, bone clatter and rattle; the automaton no voice, metal, ticking, grinding joints, oil hissing |
| 3b | The woman | "the woman humanoid variants need a higher-pitched voice + variant to all existing humanoid sounds, or somehow figure out a way to make it come off with a more feminine affect" |
| 4 | Places | **A**: each place sounds like itself: the ring and its walls echo, the open field and the ruin barely do; a quiet steady bed under each (wind over the field, the ring's room tone); fire, water and moving mechanisms heard while they run; no music |
| 5 | Menus and screens | **B**: a quiet interface layer with its own volume: soft clicks and confirmations on every menu, beside the world's own sounds (the terminal, TAB's buckles) |
| 6 | How it reaches the owner | **C**: all six slices built on one branch, then one merge and deploy |

## 2. Goals, non-goals, anti-goals

Goals
- Every action and dynamic in the audit has a sound, and every partial
  one sounds like what it is (a blow on plate clangs, a bullet in stone
  cracks stone, a dagger's swing is not a colossal sword's).
- A sound still reads what physically happened (the first design's rule):
  its facts come from the event (weapon, material, momentum, speed,
  depth, size), not a name attached to a clip.
- Sounds that last as long as what makes them: a bow's draw, a flail's
  spin, fire, water, a turning mechanism, a place's bed.
- A voice per kind and per sex.

Non-goals
- Recorded or designed audio files (the later pass; the two layers keep
  it open).
- Music.
- Changing any rule of the game, except that the clone now hears more
  (answer 2).

Anti-goals
- Sound that lies (the first design's): a heavy sound for a light thing,
  or the reverse.
- A second list of noises: every new world sound is raised through
  `noiseAt` with its facts, so hearing, the blinded outlines and the
  clone's ears stay one set of events (answer 2). Sound-only layers
  (drips, the heartbeat, the beds, the interface) stay sound-only, as
  today.
- Fatigue: no sound identical twice running.
- A wall of noise: priorities decide what gives way when much is going on.
- No pin moves: no pinned fixture is re-recorded; existing sounds that the
  audit marks SOUNDED change only where a partial row says so.

## 3. The groundwork (slice 1)

What the audit found the voice cannot do today, and what it gains:

- **(call) Held sounds.** `Sound.hold(desc)` starts a sound that lasts and
  returns a handle with `update(desc)` (its facts change: a draw's share,
  a spin's speed, a fire's size, a gate's speed) and `stop()` (it ends as
  that sound ends, not cut off). The game keeps one handle per thing
  (per body's draw, per fire, per mechanism) and lets go of it when the
  thing goes. One-shot `Sound.play` stays as it is.
- **(call) Priorities instead of dropping.** Each sound has a weight (its
  loudness at the listener times its kind's importance: a blow and a voice
  above a drip or a bed). When the voice count is full, the weakest playing
  sound fades out for the new one if the new one outweighs it; otherwise
  the new one is not played. The counts (32 sounds; background 24) become
  part of this rule.
- **(call) The place's acoustics.** The echo is set per place: the ring
  and enclosed rooms long and stony, the field and the open ruin short
  and dry; the listener's place decides it (the place module already
  knows where the listener stands). Distance and pan as today.
- **(call) Beds.** One quiet held sound per place, under everything: wind
  over the field (gusting, never a loop you can hear repeat), the ring's
  room tone. Sound-only.
- **(call) The interface layer.** Its own gain and its own volume control
  beside today's (and mute with M as today), never echoed or placed in the
  world: soft clicks, confirmations, a refusal. Sound-only.
- **(call) Open lists.** The kinds, materials and speakers are no longer
  closed: stone, timber, earth, bone, glass (and what the place's matter
  has) arrive as themselves, and speakers carry a kind and a sex (section
  6).
- **(call) New noises are heard by the clone.** A new noise kind gets a
  loudness in `Noise.KINDS` (game/client/noise.js), by how far it carries
  (a bowstring's creak near, a gate or the bell far). The clone's mind
  hears it through the existing path; how it reacts is judged in play.

### As built (slice 1)

- **Held sounds.** `Sound.hold(desc, view)` gives a handle at once:
  `update(desc, view)` re-places it and tells the recipe the new facts
  (and starts it if it could not start yet: no audio, muted, no room);
  `stop()` lets it end as it ends; `playing()`. A held recipe is a
  function per kind in `HELD` (sound.js), like the one-shots in `KINDS`,
  returning `{ update(d), stop() }`. Its noise comes from long buffers of
  lengths that never line up (`longNoise`), so nothing is heard to loop.
- **Priorities.** Weight = loudness at the listener × `Sound.IMPORTANCE`
  (blow, clash, shot 1; voice, fall 0.9; step 0.45; rustle, scrape 0.3;
  drip 0.2; whimpers and pants 0.35; an unlisted kind 0.5). With 32
  playing (background kinds: 24), a new sound fades the weakest out in
  30 ms if it weighs twice as much, else it is not played. Later slices
  add their kinds' rows to `IMPORTANCE`.
- **Acoustics.** One echo per place (`ACOUSTICS`): `room` is the old
  stone room exactly; `ring` the same stone, 1.8 s and wider; `field`
  0.35 s, dull and half as loud. `SoundEvents.acousticOf(place, pos)`
  says which: the ring (its plan has the bell) is all `ring`; in the
  field, inside one of the plan's `room` boxes (undercroft, tower, mill)
  is `room`, else `field`. main.js's `layersFrame` calls
  `Sound.setPlace(...)` every frame with the camera's position
  (`SoundEvents.listenerAt(listenerView)`).
- **Beds.** A held `bed` per place, started by `setPlace` once audio is
  on and glided over when the place changes: gusting wind (a band of air,
  a rumble, a whistle in strong gusts, at random times) over the field;
  a low room tone with a faint hum and a little wind in the ring and in
  rooms. Not counted among the voices, never echoed or placed; muffled
  with the rest when hurt. Levels in `BED_LEVEL`, by ear.
- **The interface layer.** Its own gain into the limiter (past the
  world's volume, the muffle and the echo), its own slider ("ui") beside
  the sound slider, kept in localStorage; M and the mute button mute
  both. `Sound.ui(name)`: click, confirm, refuse, open, close. Wired only
  to the controls themselves: letting go of the ui slider clicks,
  unmuting confirms.
- **Open lists.** SoundEvents passes stone, timber, earth, bone, glass
  and the place's material names (flag, cobble, ashlar, rock, plank, ice,
  rope, cloth, coal, spikes, grass, floor, wall) through; the voice hears
  each by its family (`FAMILY`). A blow with no tissue on stone, timber,
  earth, glass or bone is `strike`: a stone crack with chips (and a
  whine on a ricochet, now carried), a timber thunk, an earth thud and
  dirt, glass ringing. Drops, scrapes, clashes and swaps take the new
  families too. A voice carries `creature` (man, woman, orc, undead,
  skeleton, automaton) and `sex` (male, female; none for a skeleton or
  automaton), from `SoundEvents.speakerOf(Creature row name, form)` in
  `speak`; every one still uses today's throats (`throatOf`, slice 4).
- **New noise kinds.** One row in `Noise.KINDS`; `noiseAt` reads it
  through `Noise.reachOf`, which warns once in the console for a kind
  raised with no row and no reach (the clone would not hear it). A new
  kind's sound is then a `FACTS` row in SoundEvents and a recipe in
  Sound's `KINDS` (or `HELD`) and `IMPORTANCE`.
- Three sound tests' expectations changed: the voice's description has
  `creature` and `sex`; "glass" is now a known material, so the two
  "unknown material" checks use "cheese".
- Not checked: how any of it sounds (levels, the beds, the echoes are
  first guesses for the owner's ear); the field place (the server ran
  the ring).

## 4. Ranged (slice 2)

- The bow: nock, the draw's creak as a held sound following the draw's
  share and the bow's weight, the loose (string and limbs), the string's
  ring after. The longbow deeper and heavier, the crossbow: spanning
  (a ratchet or a strain, held), the latch, the loose (a hard snap).
- Throwing: the wind-up (cloth and breath, held), the release (by the
  thing's weight), its flight (a whirr for a spinning thing: knives,
  axes; a hiss for a javelin; nothing for what falls quietly).
- Arrows and bolts in flight: a short hiss passing near the listener.
- What a missile meets, by material: flesh (by depth: a thud, a wet
  tear), plate (a clang or a glancing ring), a shield (wood: a hard knock;
  metal: a ring), timber (a thunk), stone (a crack and a skitter), the
  floor and earth (a dull thud), water.
- **A body struck by a missile cries out** as a struck body does from a
  blow (today ranged hits are silent; `shot(msg)` in main.js plays
  nothing).
- Guns: each its own shot (pistol sharp, revolver heavier, rifle a long
  crack and a rolling tail) from its row's facts, not only muzzle speed;
  the reload (by gun: magazine, cylinder, bolt), dry fire, a round into
  stone, timber, earth and flesh each as itself, the ricochet's whine, a
  round through a plank, bone fragments.
- Pulling an arrow out (E): the drag and tear, by depth.

### As built (slice 2)

- **New noise kinds** (`Noise.KINDS`, reach in m): `bow` 6 (a nock is
  raised at 2, a let-down at 2, a crossbow's latch at 3), `draw` 2.5,
  `throw` 4, `whiz` 3, `missile` 8 (as a blow), `reload` 3, `pull` 2. Each
  has a `FACTS` row in SoundEvents and a recipe in sound.js. Held kinds
  (`SoundEvents.HELD_KINDS`, recipes in `HELD`): `draw`, `windup`, `fly`,
  `loading`, `pulling`; each raises its noise once as it starts (the
  clone hears it), then is a `Sound.hold` handle kept in main.js's
  `rangedHeld` and fed each frame by `rangedFrame` (in `layersFrame`).
- **One path for both bodies.** `lineSound(line)` hears the wire lines
  either body sends (`nock`, `letdown`, `reload`, `pull`, `pull-done`,
  `pull-stop`): the player's at their call sites, the clone's in the
  Archer's and Gunner's line loops. The loose is heard in `bowInput` and
  `cloneLoose`; the throw in `throwWindUp`/`throwLaunch` (shared); draws
  and wind-ups from `bowDraw`/`cloneDrawing` and `throwWinds`.
- **The bow.** Nock: shafts rattling and the nock's snap. Draw: creak
  grains by how fast the draw moves, its share and the bow's draw weight,
  a strain rising under it, faint creaks while held at its most. Loose:
  the string's slap, the limbs' thump, a rush of air, the string's ring by
  the share; the longbow lower with a longer ring; the crossbow spanning
  is a ratchet with a strain, its latch a click-clack, its loose a hard
  snap with the lock's clank. A let-down: a few soft creaks.
- **Throwing.** Wind-up (held): cloth gathering with the share and a
  breath drawn in. Release: the arm's rush by the thing's weight and the
  share, and the thrower's effort voice (as a swing's). Flight (held,
  placed on the thing): a whirr pulsing twice a turn at its spin for a
  tumbling or flat thing, a hiss for a point-first one, by its speed.
- **Missiles.** Passing within 2.5 m of the listener (not one's own) or
  the clone's head: `whiz` once (an arrow's falling hiss; a round faster
  than sound a snap and a whine). Meeting the place (`missile`): by the
  block's material (its name when SoundEvents knows it, else its class):
  timber a thunk and, stuck, the shaft's quiver; earth a dull thud; stone
  the point's crack and the shaft clattering; a thrown thing that does not
  stick a knock or short ring of its own material (its clatter to rest
  is the existing `drop`). Into water: a splash and a plop. A held thing
  met (Bout.weaponTouch's solid, read as a clash reads it): a shield's
  wooden knock (and an arrow's quiver) or metal ring, a blade's ring.
- **A missile on a body is a blow.** `bowShot` and `throwShot` hand a
  cut-like record to `awaitBlow`; the `shot` reply gives it to
  `blowStruck` (`missileStruck`), so `hearBlow` hears it from its voxel
  changes (flesh by depth, bone, lodged) **and the struck body cries**.
  Its facts add `missile` (arrow, bolt, round, thrown), `armour` (the
  body's: most of its armour's cells, plate, mail or cloth) and `heldMet`.
  Plate cut is a clang; nothing cut on an armoured body a glancing ring;
  mail a jingling crunch; cloth a thump. A round through bone adds
  fragments' clicks.
- **Guns.** The shot from its rows: the round's energy (weight × speed²),
  the barrel's length, two hands, firing on; heavier energy a lower,
  longer boom and a harder crack; a long gun's big charge a rolling tail;
  a slide's or bolt's clack and now and then a case tinkling (not the
  revolver). Reload by feed (`SoundEvents.feedOf`: a `round_ms` row a
  cylinder, a two-handed gun a rifle, else a magazine): released, slid
  out, dropped / seated and the slide or bolt racked; the cylinder swung
  out with its empties tinkling, each round pushed in (held `loading`, at
  its `round_ms`), snapped shut; let go early, a click. A round through a
  plank splinters out the far side (`strike`'s `through`).
- **Pulling an arrow out.** Held `pulling` while E pulls (either body): a
  wet drag by depth, small tears, a grind on bone. Done: a tear by depth,
  a crack on bone, a wet pop, and a low cry. Depth is read from the
  body's voxels: how many cells of its part lie past the head's cell
  along the arrow's way out (`lodgedDepthOf`, up to 6). Pulling one from
  the fallen: the done sound.
- Two tests' expectations changed: `SoundEvents.KINDS` (the six new
  one-shot kinds) and `Noise.KINDS` (the seven new reaches).
- Left silent: fetching an arrow from the floor (slice 6, handling).
  A round or arrow passing is heard once per missile per ear.
- Not checked: how any of it sounds (all first guesses for the owner's
  ear). In the page (8099, the ring): the pistol's shot, a round on the
  wall, the reload's start and done, a thrown pistol's wind-up, release,
  effort, flight and landing ran without errors; every new one-shot and
  held recipe played through the real Web Audio graph. Not played: the
  bow and crossbow in hand (the ring's rack would not give one), a
  missile into a body (the clone stayed behind its gate), the clone's
  own ranged sounds, water, a shield met.

## 5. Melee and weapons (slice 3)

- The swing's whoosh by the weapon: length, weight, shape and speed (a
  dagger's flick, a sword's hiss, a great weapon's slow heavy rush, a
  spear's short push for a thrust).
- Blows on armour: plate a clang by momentum and the plate's thickness
  (a dent duller, a glance brighter), mail a jingling crunch, padding and
  cloth muffled, the strap tearing, a piece knocked loose clattering down.
- A finishing blow by its own weight; the stomp; a shove.
- A weapon meeting a wall or the floor as an impact by material, not a
  scrape (a scrape only when it slides).
- The flail: the chain's rattle carried; the spin as a held whirr rising
  with the head's speed; the chain wrapping a blade or a rim.
- Weapon damage: a blade snapping, a chip, bone marking an edge, stone
  scuffs, the whetstone (U) as a held stroke, the anvil (E) as hammer
  blows.
- Taking and stowing by place (hip, back, pouch, pack), and the clone's
  own handling (its rack takes, stows, draws and pulls: today only the
  player's make a sound).

### As built (slice 3)

- **New noise kinds** (`Noise.KINDS`, reach in m): `impact` 6 (a weapon
  meeting a wall or the floor), `shed` 5 (an armour piece knocked loose),
  `shove` 4, `chain` 3 (a flail's chain wrapping; carried or spun, raised as
  its rattle starts and every 0.5 s while it spins, out to 9 m at the
  spin's fastest), `damage` 4 (a snap raised at 8), `hone` 3, `anvil` 12.
  Held kinds: `flail` (its rattle and whirr) and `hone`.
- **The whoosh** reads the swing's row (`swingFacts`: length, weight,
  style, `thrust` from `Attack.drivesIn`, a tip speed from the arc over the
  active stage): a fist's whiff, a thrust's short push, a dagger's or short
  blade's flick, a sword's narrow hiss (a faint edge whistle), a great
  weapon's broad rush with a low roar under it, a flail's head a lower
  whirr. The wind-up stir is a touch heavier for a heavier weapon.
- **Armour in melee.** A swing's blow reads the armour where it struck
  (`blowArmour`: the struck part's armour cells, or the part whose joint is
  nearest; heavy and works plate thick) and what the armour's own voxels did
  with the blow (`itemChanged`: cells cut, cells pushed in). Plate cut a
  clang with a tearing edge, dented a dull thunk with a choked ring, nothing
  changed a bright glancing ring; thick plate lower and longer. Mail a
  jingling crunch fuller with what was cut; cloth muffled, a soft tear when
  cut. An automaton's shell (armour tissue) is plate. A piece knocked loose
  (worn, then in the `shed` list): the strap tearing, the buckle, then the
  piece clattering down by what it is.
- **A finishing blow** on a body lying down adds a floor thud by the blow's
  momentum and the weapon's weight; **the stomp** a heavy heel stamp; **a
  shove** (a blow pushing a guard back, a parry's throw) the feet skidding
  by the distance, a stamp after a parry.
- **A weapon meeting the place** is an impact (`wallHeard`, now a noise):
  the block's matter struck (stone, timber, earth...) by the weapon's weight
  and speed, the weapon's own ring or knock under it, a quiver when it
  stuck, a scrape after only when it slid along (a live weapon whose speed
  along the surface beat its speed into it).
- **The flail.** Held `flail` on its head while its chain moves or it
  spins: link clicks by the head's speed; spun, a swell of air each turn at
  its turning rate, rising with speed and share; let go when it hangs still.
  The chain newly bent over a blade or a rim (`Chain.step`'s pivots) is a
  wrap: links rattling, slapping steel or wood, a clank as it draws tight.
- **Weapon damage** from the item's voxels (`itemChanged`): a big loss a
  snap, a small one a chip; new marks the stone's when its holder's weapon
  just met the place, else bone's (a clash's nicks stay the clash's sound).
  U is a held whetstone stroke (rasps along the edge's length, keener as it
  hones); E at the anvil a hammer blow every 450 ms and a last one.
- **Handling by place, both bodies.** `handlingHeard` compares each `holds`
  frame with the last: a thing between a hand and the hip, the back, a
  pouch or a pack is a stow or draw there (the back a longer slide with a
  strap's creak; a pouch a flap and a knock or clink; the pack its buckle
  and a rummage). The clone's takes and puts are heard here too; the
  player's are still heard as asked (rack or floor). Q's stow and draw now
  sound with the server's answer, not the key. TAB moves between those
  places sound the same way. More than three moves at once (a body made
  anew) are not heard. A broken-off end takes its sound from its voxels'
  material.
- Two tests' expectations changed: `SoundEvents.KINDS` (six new one-shot
  kinds) and `Noise.KINDS` (seven new reaches).
- Left as it was: the torch lit (a take click, for slice 5), the charge's
  build-up, the guard raised or lowered, pulling a stuck weapon free, a flail
  head thrown, the debris's own landing (the existing drop).
- Not checked: how any of it sounds (first guesses for the owner's ear). In
  the page (8099, the ring): the browser pane was hidden (about 2 frames a
  second), so a swing's active stage was skipped and no swing, blow or wall
  hit could be played in the game; every new recipe and both held ones
  played through the real Web Audio graph without errors, and in the game
  the whetstone's held sound started and Q's stow and draw were heard at
  the hip. Not played in the game: armour blows, a shed piece, a shove, the
  flail, a snap or chip, the anvil, the clone's handling.

## 6. Bodies and voices (slice 4)

- **(owner) A voice per kind** (answer 3): the man as today; the orc
  deeper and rougher (lower pitch, a larger throat, more grit); the undead
  no pain cries, wet groans and a gurgle on effort and death; the skeleton
  no voice: bone clatter, its joints clicking and its frame rattling as it
  moves, a collapse of bones as it dies; the automaton no voice: the
  ticking of its works, joints grinding (louder as they jam), oil hissing
  and spitting from a cut, a winding-down as it stops.
- **(owner) The woman** (answer 3b): every vocal sound of a woman (effort,
  hit, scream, severed, death, whimper, shiver, pant, breath) gets her own
  throat: a higher pitch, a smaller vocal tract (higher formants), a
  breathier source and her own contours of delivery, so that it reads as
  feminine and not as the man's voice sped up. The builder tunes this by
  ear and says what was done.
- Bodies landing: a ragdoll's contact with the floor (by speed), a body
  landing on a body, a fall from a height by the drop, a body crushed by
  falling matter.
- Ribs and the skull breaking: a crack of their own.
- Bandaging (a held wrap), the undead's ooze, the automaton's oil.
- Deaths by cause: bleeding out, drowning, burning, each as itself.
- Movement: the landing by the drop's height; going down, rolling,
  crawling and rising heard as cloth, armour and the floor; armour's
  weight and the pack's in the steps; wading by depth.

### As built (slice 4)

- **The woman's voice** (sound.js `throatOf`, `KINDS_OF_THROAT.woman`,
  `VOWELS_F`). Every vocal sound of hers goes through her own throat:
  effort, hit, the scream, severed, death (each cause), whimper, shiver,
  pant, the gasp (`breath`), and the cries from missiles (they are hit
  cries). What it does:
  - Pitch 1.72× the man's (the player about 220 Hz, the clone about 179).
  - Her own vowels: each of the man's vowels moved formant by formant by
    the women-to-men ratio for that vowel in Peterson and Barney (1952).
    Front vowels' second formant goes up most (about a quarter), back
    vowels' first formant least. So it is not one scale on everything,
    which would sound like the man sped up. Her scream's high piercing
    band sits at 4.1 kHz (his is at 3.4).
  - A softer source: the sawtooth is low-passed at 11× her pitch, so she
    has fewer upper harmonics. More breath under the voice, aspiration
    noise high up (above 2.6 kHz), and a slower, breathier start (attack
    × 1.35).
  - Her own delivery: in every contour, rises go further (to the power
    1.14) and falls go less far (0.72). Her cries peak higher and her
    endings stay up instead of sinking. After a voice that is not choked,
    a short falling breath ("h").
  - Vibrato at 6.2 Hz (his 5.5). A woman of another kind keeps her vowels
    and her breath, with that kind's size and grit, about 1.55× its pitch.
- **A voice per kind.** The man is exactly as before. **The orc**: 0.66×
  pitch and 0.82× formants (a bigger throat). A square wave an octave
  below adds a growl, and the voice shakes slowly (28–40 Hz). Flat rises,
  deeper falls, a lower scream band. **The undead**: no pain cries. A hit
  or a severed piece is a low wet groan that never rises; an effort is a
  wet grunt; its death is a long groan sinking into a gurgle (bubbles
  sweeping up over a thick low wash). It never whimpers; its laboured
  breath is a wet rasp. **The skeleton**: no voice. Effort is joints
  clicking; a hit makes its frame rattle (dry bone knocks and clicks); a
  severed piece is a bigger clatter; a shiver is teeth chattering. Its
  death is a collapse: the frame sags, then bones fall in a run of knocks,
  with the skull's hollow knock among them and a few settling after.
  **The automaton**: no voice. Effort is a servo whine and a ratchet; a
  hit is an inside clank, a spring's twang and gear teeth skipping; a
  severed piece adds a snap and oil spitting. Its death is winding down:
  12 escapement ticks, each 1.2× slower than the last, a whine falling,
  then a last heavy clunk. Neither the skeleton nor the automaton
  breathes, pants or pleads.
- **Held frames** (`frame`, held per body while it lives). The skeleton's
  bones rattle as it moves, quicker and louder with speed, and a stray
  click comes now and then when it stands. The automaton ticks (tick, tock)
  with a whir that rises with speed. Its jam is `Creature.slowOf` (how far
  below `auto.slow_pm` its oil is). As the jam grows, a held grinding rasp
  rises, grinding bursts come more often and louder, and the ticks slow
  and stumble.
- **Oil, ooze, bandaging.** A blow that cuts an automaton hisses and spits
  oil; one that cuts an undead adds a thick, slow squelch (`blow`'s
  `creature`). Drips after a deep cut are by the bleeding body's fluid:
  ooze is a slower, lower, sticky drop; oil is a thick plop (`drip`'s
  `fluid`). Bandaging is a held `wrap`, for the player's O and the clone's
  wrap alike: a strip torn off, then turn after turn of cloth drawn round
  with a creak as it tightens, and a last tug when it is done.
- **Bodies landing.** A body going down is now heard **when it meets the
  floor**. The `fall` noise still goes to the clone when the caps change.
  The sound waits (`fallsHeard`) for the ragdoll's first contact and is
  played there, by its contact speed, what it met and its armour. If no
  contact comes within 700 ms, it plays where the body is. Later contacts
  (bounces, a roll) are a `land`, by speed. On a body (a living one lying
  under it, or a corpse) it is a dull fleshy thud with no floor in it;
  a corpse piece landing on a body sounds the same. Plate armour clatters,
  mail jingles, an automaton's shell crashes, and a skeleton is a clatter
  of bones. A fall from a height (`landed`, Fall's `drop`) is a `land` by
  its drop: on the feet, a stamp, with the knees folding past about 1.2 m.
  A body crushed by falling matter (`pieceLands`) is a `crush`: the mass's
  boom, the matter's own crash, and bones crunching with a wet give (dry
  bone for a skeleton, a buckling shell for an automaton).
- **Ribs and the skull** (`breaksHeard`, from the breaks frame): a rib or
  skull break that is new or worse than before is a `crack`. Ribs are a
  muffled crunching run of two or three inside the chest; the skull is a
  sharp hollow crack with a knock. A break all the way through is louder.
  An automaton's frame breaks with a metal snap and a twang.
- **Deaths by cause** (`deathOf(row, aware, { creature, aflame })`).
  Bled out: a long breath going out, then one or two fainter ones, no
  rattle. Drowned: choked gasps with bubbles. Smoke: coughing that ends in
  a choke. Aflame and awake: a scream breaking into gasps. A skeleton or
  an automaton always gets its `collapse`, even from a brain death. Head,
  brain and heart deaths are as before.
- **Movement.** Each step carries the body's `armour` (plate: a small
  clank; mail: a jingle) and its `load` (kg: armour and gear, taken back
  from their burdens). The load adds to `stepWeight`, up to twice as heavy
  at 50 kg. A worn pack knocks now and then. Water depth at the foot gives
  a splash by depth (wading). A skeleton's foot is a bone tap and an
  automaton's a clank. Going down at will, rolling, rising, and each pull
  of a crawl (every 550 ms while it moves) is a `move`: cloth, thumps on
  the floor, and armour clanking or jingling (plate scrapes on a crawl).
  The skeleton clicks and the automaton whirs through all of these.
- **New noise kinds** (`Noise.KINDS`, reach in m): `land` 6 (raised up
  to 1.5× for a hard meeting or a long drop), `crush` 10, `crack` 3,
  `move` 2.5 (a crawl's pull 2), `wrap` 2, `frame` 3. Held kinds: `wrap`,
  `frame`. All of them are raised from main.js for both bodies by the same
  code (`bodiesFrame`, `bodyLands`, `breaksHeard`, `landed`, `pieceLands`).
- Two tests' expectations changed: `SoundEvents.KINDS` (four new one-shot
  kinds) and `Noise.KINDS` (six new reaches).
- Left silent or as it was: jump take-off, crouching, waking up,
  retching, the lung's wheeze, blood in the eyes, plate pried off an
  automaton, a ragdoll in water (beyond the splash when it lands in it).
  Water's own sounds (swimming, going under) are slice 5's.
- Not checked: how any of it sounds (all first guesses for the owner's
  ear, the woman's voice most of all). In the page (8099, the ring), every
  new recipe played through the real Web Audio graph without errors:
  every kind and sex for every gesture and death style, land, crush,
  crack, move, the new drips, the gasp, and both held recipes. Walking in
  the game ran the new step facts and `bodiesFrame` with no errors. Not
  played in the game: another kind or a woman in a fight, a fall, a
  ragdoll's landing, a crush, a break, bandaging, a crawl or a roll.

## 7. The place (slice 5)

- Water: wading by depth, swimming strokes, a splash by mass and speed
  (a body, an item, a falling piece), drowning (bubbles and gasps).
- Ice: a slip, the skid.
- Fire: a held crackle by the fire's size, catching and flaring, oil
  poured and lit, a torch lit and carried, a body burning, a fire put out.
- Smoke: nothing of its own (it is heard as the fire).
- Mechanisms: each as a held sound while it moves, by its kind (turn,
  slide, hinge, swing) and speed: gates, ropes, the chandelier's and the
  cage's chains, the trap; a stop's clank.
- Matter breaking: a block broken by its material (stone cracking,
  timber splintering), pieces falling (a held rush for a large fall) and
  landing by mass and material, rubble settling, a body crushed.
- The beds (section 3) for each place.

### As built (slice 5)

- **New noise kinds** (`Noise.KINDS`, reach in m): `splash` 6 (raised up
  to 2× by mass × speed), `swim` 3 (as a body starts to wade, swim or go
  under), `slip` 3, `fire` 6 (oil's flare 1.6×; a torch lit 3; out, hiss
  and oil spilt 4), `mech` 10 (a lever 4; a fast heavy stop 1.5×), `break`
  8, `rubble` 10 (up to 2× by mass). Held kinds: `swim`, `skid`, `blaze`,
  `flame`, `works`, `rush`. All raised from main.js's `placeSoundFrame`
  (in `layersFrame`), `breaksHeard` (placeChanged), `rubbleHeard`
  (fallingFrame) and the `lit` handler, the same code for both bodies.
- **Mind the mix.** Fires, small flames, mechanisms and falling pieces are
  held only for the nearest few within 30 m of the listener (6 fires, 4
  flames, 6 mechanisms, 3 falls: `keepNearest`); burning blocks within
  1.2 m of one another are one fire. `blaze` and `flame` are background
  kinds (they give way first). Importance rows added for every new kind.
- **Water.** A body's middle (living or dead: a jump, a fall, a ragdoll)
  or a loose piece (corpse, part, item) going down through the surface
  faster than 0.8 m/s is a `splash` by mass (a body 75 kg and its load;
  an item its row's weight) and speed: the slap, the water thrown up, a
  plunge (a small thing a plop), drops falling back. Held `swim` per
  living body: wading (a wash about the legs by speed and depth; steps keep
  their own splashes), swimming (strokes, quicker the faster), under (a
  low wash, a few bubbles), drowning (under with no wind or locked:
  bubbles bursting, a choked heave). Its head coming up after 1.2 s
  under, a gasp (`breath`). A loose piece's landing under water plays no
  dry clatter. Fallen matter landing in water is a big splash.
- **Ice.** On its feet on ice above 0.5 m/s, a held `skid`: a thin glide
  hiss by speed, and the soles scraping as the feet fight the slide (how
  fast its speed changes: on ice at most about 12 m/s²). A `slip` (the
  sole shooting out, the weight caught, the armour's jolt) when the feet
  start fighting after a calm glide, or on stepping onto ice above 3 m/s.
- **Fire.** From the `fire` frames: blocks newly burning are one `catch`
  (a whoomp by their size; with oil a flare and a roar); a block no longer
  burning is out (under water a hiss of steam; else its last breath and
  crackles); oil newly on blocks is spilt (a thick glug, spatter). Each
  fire held (`blaze`): a roar by its size and oil, the flutter, crackles
  quicker the bigger (a candle a faint flutter). A body catching, burning
  (by its parts aflame, with a sizzle) and put out (doused: a hiss). The
  lit things drawn (torches carried, on sconces or the floor) a held
  `flame`, tearing louder as they are swung; a hot blade ticking; holding
  E at a fire a flame wrapping the thing. The `lit` answer is heard as
  itself (a torch's or an arrow's head catching, a blade come out hot), not
  the take click, for either body.
- **Mechanisms.** Every mechanism moving is held (`works`) by its motion,
  main matter, mass (its blocks' volume × density) and speed (its pose's
  rate: at its rim, along its slide): the mill's wheel a paddle slap per
  paddle and its axle groaning; gears and the windlass knocking quicker
  with speed; a slide grinding in its slot (iron scraping with its chains
  running, timber rumbling), let fall a rush of air; a hinge creaking by
  its speed; a swing's air and, as it turns back at each end, its rope's
  creak or its chain's clink. A mechanism moving by its own motion
  starting or stopping is a `mech`: a jolt as it takes its weight; a clank
  by mass and speed, a door's latch, a dropped one's crash. A swing dying
  away has no stop. **The ring's portcullis gates (the ladder's, slice
  6) share this code and already sound as iron slides.**
- **Matter.** A fight's changes to the place: blocks cracked further or
  broken are a `break` by matter (stone a crack, crunch and chips, broken
  its pieces knocking down; ice and glass ring; timber the creaking give,
  the snap and splinters; earth a crumbling thud; iron a clank), the two
  biggest matters a change, fuller for more blocks; a block burnt through
  a crumbling crackle. A falling piece of 300 kg or more dropping 1 m or
  more is held rushing down (`rush`). Landing: `rubble` by mass, drop and
  matter: a boom, the matter's crash, then the rubble settling.
- Slice 4's `crush` counted a piece's blocks wrongly (a Set's length); it
  now reads its size.
- **The field's bed.** With `DUEL_PLACE=field` the listener's place reads
  `field` (no bell in its plan) and gets the wind; in its rooms, `room`.
  Not tuned.
- Two tests' expectations changed: `SoundEvents.KINDS` (six new one-shot
  kinds) and `Noise.KINDS` (seven new reaches).
- Left silent: spikes (a body on them is the server's harm), a ragdoll
  floating about (only its going in), a landing on ice (the ordinary
  landing), the listener's own hearing under water (not muffled), a
  pendulum striking a body (the server's harm; not checked).
- Not checked: how any of it sounds (first guesses for the owner's ear).
  In the page (8099, the field): the bed read `field`; the sconce torches
  and the candles and brazier were held; the mill's wheel, gear and
  pinion held turning; shutting the sluice was heard (the lever's start
  and stop, the sluice gate's start and stop, the wheel's stop); every new
  one-shot and held recipe played through the real Web Audio graph without
  errors. Not played in the game: a splash, swimming, drowning, ice, a
  fire catching, oil, a body aflame, a block broken, a fall of matter, a
  door, the portcullis, a pendulum, the clone's own.

## 8. The ladder and the interface (slice 6)

- The portcullis gates (held, rising and falling, a heavy stop), the bell
  (struck, carrying far), a bout's start, the reprieve, a yielding
  opponent walking out, the opponent's return.
- The terminal (a world thing: its mechanism as points are banked; the
  body re-forming).
- The interface layer (answer 5): the chooser, the terminal's panel, the
  backtick menu and its tuning panel, TAB (pick up, drag, drop, refuse),
  the run report and the death screen, the weapon lab page (which then
  loads the sound code and plays a test bench strike's sound).
- Handling heard in the world: armour straps (a held buckle and cinch,
  per kind's strap time), the pack (its buckle, reaching in and out), the
  quiver, looting.

### As built (slice 6)

- **New noise kinds** (`Noise.KINDS`, reach in m): `bell` 40, `terminal` 4
  (a body re-forming 3), `gear` 2 (a guard 1.5, a pack or quiver 2.5, aim
  1.5), `wrench` 3, `jump` 3, `crouch` 1.5, `retch` 3. Held kinds, each
  raising its own noise as it starts: `charge` 2, `handle` 2, `pry` 3,
  `wheeze` 2. Importance rows for all; `land` takes `on: spikes`.
- **The ladder** (`ladderSoundFrame`, from the gates' rows ladderStep
  reads): your gate lowering after a win is the bell struck (a bronze
  bell's partials, the hum beating, about 4 s, at the bell); the
  opponent's gate shutting with it inside is the bout's start (two
  strokes); your gate rising after a win is the reprieve (one soft,
  damped stroke) and your body re-forming. A yielding or returning
  opponent is heard by its gate (slice 5), its drops and steps; a return
  ends in the start's strokes. Not on a connect's first frame.
- **The terminal** as a stone with works (`bankHeard`, from the `points`
  and `ladder` frames): opened (a lid grinding, a catch), points banked (a
  ratchet click each, a weight dropping), spent (the ratchet back, a deep
  clunk) and the body re-forming at the body (a low swell, sinews
  creaking, a breath drawn; a skeleton's bones knocking into place, an
  automaton's works winding up).
- **Handling.** Armour strapped on or off is a held `handle` strap, both
  bodies, by the piece's suit and its strap time (straps drawn and
  cinched, buckles, the piece shifting; done, a last cinch and buckle). A
  piece put on at once (the stand, the clone dressing) and a stand
  refilled are `gear` don and refill. The pack: a held buckle for its 2 s
  and a held rummage for a 1.5 s reach (from the doll's lines: the clone
  does not use the pack), `gear` pack-on and -off as the server says; the
  quiver's on and off; an arrow fetched (`fetch` lines, both bodies); a
  plate pried (held `pry`; it falls as slice 3's `shed`).
- **The sweep** (`sweepFrame`, both bodies by one code): a held swing's
  charge (grip creaks, strain, a held breath, steel trembling at full); a
  guard raised or lowered by its item; a stuck weapon wrenched free; a
  jump's take-off above 1.5 m/s; crouching and rising; a retch per wave
  (a choked heave in its throat, the splatter); a held wheeze while
  breathless; waking from unconsciousness, a gasp; a landing on spikes
  (the points knocking, wet punctures); a swinging weight past 1.2 m/s or
  a dropped part meeting a body, a `crush` (the client's `caught`, once a
  pass: the server's harm sends no reply of its own); the player's bow or
  gun raised (aim). The listener's head under water closes the mix
  (`UNDER_MUFFLE` 0.85). A flail head let go was already the swing's.
- **The interface layer**: the chooser (open, close, a click per step,
  confirm, refuse), the terminal's panel (click, refuse at no points,
  confirm, close), the tuning panel (open, close, buttons click, Enter
  confirms), TAB (open, close, pick on a drag, place, refuse on a
  refusal), the report (open, close) and the death screen (a low toll).
  New UI sounds: `pick`, `place`, `toll`.
- **The weapon lab** (`/lab`): the page's own files are now
  sound-events.js, sound.js and lab.js (page.rs `LAB_FILES`); the bench's
  strike is heard by its result: a blow from its force, flesh cut and
  crushed, bones broken, the armour cut, dented or turning it; on stone or
  the post an impact of that matter.
- Two tests' expectations changed: `SoundEvents.KINDS` (seven new one-shot
  kinds) and `Noise.KINDS` (eleven new reaches).
- Left with a reason (the audit): a pack sinking (its splash and drop are
  heard), bleeding after the run (its drips), blood in the eyes (a sight),
  a crosshair tick (it would be a hit indicator).
- Not checked: how any of it sounds (first guesses for the owner's ear).
  In the page (8099, the ring): the chooser, TAB, the tuning panel and the
  report's interface sounds; a win's reprieve, re-form and points banked
  heard in the game; every new one-shot, held and interface recipe played
  through the real Web Audio graph without errors; on `/lab` the bench's
  body, plate, mail, stone and post strikes played. Not played in the
  game: the bell (the player could not be walked to it), the bout's start,
  the terminal's panel and a spend, straps, the pack, the pry, a charge,
  the guard, a wrench, a jump, a crouch, a retch, a wheeze, waking,
  spikes, a pendulum, under water, the clone's handling.

## 9. How it is built and judged

- **(owner)** All six slices on one branch (`claude/sound-pass`), then
  one merge and deploy (answer 6).
- **(call)** The facts each sound needs are read where the event is
  already known in the browser; no server rule, save format or pinned
  fixture changes. If a fact truly needs the server, the builder stops and
  asks.
- **(call)** Volumes, the interface volume and mute live in the browser,
  as today. A new number that shapes a sound is a constant in `sound.js`
  (tuned by ear); a new number that changes the game (a noise's loudness
  to the clone) is a constant in `noise.js` beside today's, named in the
  report.
- **(owner) Minimal testing:** "I want to minimize testing for this sound
  pass, I feel like the best way to assess your work is to actually
  experience it." No new tests are written for sounds; builders only keep
  the existing suites passing (`main.js` has a parse test) and load the
  page to see it runs without errors. The full suites run once before the
  merge. The owner judges every sound by ear in play.
- The audit file is the checklist: each slice marks its rows done, and
  at the end every row is SOUNDED or says why not.

## 10. Calls for the owner to check

- Held sounds and priorities as above.
- The interface layer has its own volume.
- New noise loudnesses for the clone live in `noise.js` beside today's.
- The order of the slices (groundwork, ranged, melee, bodies, the place,
  the ladder and interface); any can move.
