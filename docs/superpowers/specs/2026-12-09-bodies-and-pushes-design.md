# Solid bodies and pushes

2026-12-09. For the duel (the ladder arena) and the deathmatch alike. Approved by the owner 2026-12-09, to be built before deathmatch slice 4 (the bots).

## 1. What the owner asked for

> it's actually possible for me to run entirely through an opponent ...
> Due to the layout of the level, one of my hopes is that it's actually
> possible to forcibly push other players off of surfaces, whether this is
> an extension of recoil or parrying or shield pushes, like shield bashes
> ... if players are directly right next to each other, body to body, that
> instead of the weapon's blade or blunt implement connecting with the
> opponent, maybe the haft or the flat of the blade or the sheer act of
> swinging forcibly pushes the opponent backwards ... we introduce true
> player-to-player collision and the pushback mechanism that I've described.

## 2. Today

- **Bodies.** Only the player is blocked, and only by the clone
  (`Move.blocks` in movement.js, called from main.js): each body is an
  upright cylinder of radius 0.25 m. Once the two overlap (after a lunge
  or dash) the check lets go and the player walks through. The clone is
  not blocked by the player. Slice 2's extra fighters block no one.
- **Pushes.** No blow, parry or recoil moves a body. The shield's shove is
  a strike with its face: it loads a guard and can hurt, and moves nothing.
- **What meets.** A weapon's zones along its length (`arms.rs`,
  `zone_at`) already say what part of it lands where the contact falls.

## 3. The owner's answers

| Question | Answer |
|---|---|
| Two bodies walking into each other | Always solid, never through. The one driving harder moves the other: mass, leg strength, footing. Equals stall. |
| Do ordinary blows push? | Every blow pushes, by its momentum, the struck body's mass and footing. |
| Swinging at someone right against you | Whatever meets first hits: the haft, the grip, the forearm or the flat, when the blade can't reach. No new key. |
| Can a push knock a body down? | Yes, by balance. |
| Do the clone and bots push on purpose? | Yes: they drive you toward edges, and keep their own backs from them. |

## 4. Solid bodies

- Every body (player, clone, extra fighters, other players in the
  deathmatch) is solid to every other. Each is still an upright cylinder
  **(guess: its radius from the body's build, about 0.25 m for the slight
  body, larger for broad ones)**, a little lower when crouched and short
  and long when down.
- Two bodies never stay overlapped. When they meet, each moves only as
  far as the other gives:
  - **The rule:** each body's drive is its legs' push (leg strength,
    wounds) times its footing (the floor's grip: ice, snow, wet, blood),
    set against the other's mass and footing.
  - **What you feel:** walking into a heavy body in plate barely moves it,
    while it walks you back. Two equals stall chest to chest.
  - **If they end up overlapped anyway** (a lunge, a dash, a spawn), they
    are eased apart over a few frames, not passed through.
- **Corpses** do not block: a body steps over them **(guess)**.
- **Down bodies** are low obstacles, stepped over or around
  **(guess)**.

## 5. Every blow pushes

- A blow that lands gives the struck body a shove: a share of the blow's
  momentum, along the blow's direction at the contact (level part only),
  divided by the body's mass, becomes a speed the body is carried back at.
  Its footing slows it **(the share is a knob, `push.blow_pm`)**.
- So a great maul or a spear thrust drives a slight body back a step or
  two; a dagger cut barely moves it; plate does not lessen the shove (the
  momentum still arrives), only the damage.
- A blow taken on a guard or a shield pushes too: the body behind the
  guard takes the shove. A parry pushes less **(guess: the parry's share
  is a knob)**.
- A shield's shove now pushes hard (it is a blunt blow with a large face
  and the body's weight behind it). A shield bash is the existing shove,
  pushing.
- A pushed body is carried over edges: off the walkway, a bridge, into
  the moat. Falls then are judged as any fall.

## 6. Whatever meets first

- The swing runs as normal. Whatever part of the weapon, or the arm that
  holds it, reaches the body first is what hits:
  - **Too close for the blade:** the haft, the grip or the forearm lands
    first. That is a blunt blow with little damage and a good shove.
  - **A blade meeting flat-on:** it lands with its flat, blunt
    **(guess: when the blade's edge is turned more than about 45° from its
    path)**.
- The weapon rows' zones cover their whole length (haft and grip
  included) where they don't today, and the arm holding it counts as a
  blunt zone behind the grip **(guess)**.
- Nothing new to press. Crowding someone changes what your swing does.

## 7. Balance

- Each body has a balance: how big a shove its legs can take standing. It
  grows with leg strength and mass, and a wide or crouched stance. It
  shrinks with wounded legs, poor footing (ice, snow, wet, blood), and being
  mid-swing, mid-step or mid-dash **(guesses; each a knob)**.
- A shove within its balance moves it back (section 5). A shove past it
  drops it to the ground: the existing down state (limp a moment, then
  down), from which it gets up as today. Near an edge, a body knocked down
  may slide or roll on over it.

## 8. The minds

- The clone's mind, and the bots' (the same mind), know where the edges,
  drops, the moat and spikes are (from the place's map). Near an edge they
  close in and strike to drive you over it: heavy blows, crowding, the
  shield's shove. They keep their own backs from edges when they can, and
  step away from an edge after a shove.
- The same rules as for the player: no special move, only choices.

## 9. Who decides what

- **The duel:** the server judges each blow's shove (its momentum is
  already the server's), and sends it with the blow's reply. The page moves
  the struck body (the player's own, or the clone it drives).
- **The deathmatch:** the server sends the shove to the page that owns
  the struck body, which applies it. The move check allows moves a shove
  explains. Body-to-body blocking is done by each page against the others
  it sees, and the server pulls back an overlap it is sent.
- **Balance and knockdown:** the server decides, from the shove and the
  body's balance (the caps and the footing it knows), and says so with the
  blow's reply.

## 10. Knobs (names guessed)

`body.radius_mm`, `push.blow_pm`, `push.parry_pm`, `push.drag` (how fast
footing stops a shoved body), `balance.base`, `balance.legs_pm`,
`balance.footing_pm`, `balance.busy_pm`.

## 11. How it is built

Small slices on a branch, each tried on 8095 and deployed live:

1. **Solid bodies.** Every body blocks every other, both ways, never
   passed through. Walking into a body pushes it by drive and mass.
2. **Blows push.** The shove from every blow, guard and shield shove;
   bodies carried over edges.
3. **Whatever meets first.** Haft, grip, forearm and flat contact.
4. **Balance.** Knockdowns from shoves.
5. **The minds push.** Edge-aware fighting for the clone and the bots.

Order with the deathmatch **(guess)**: after deathmatch slice 3 (the
shared world) lands, and before slice 4 (the bots), so the bots are born
with pushing. The spikes change goes in on its own.

Tests stay minimal: the shove's size from a blow (mass and momentum), the
balance rule, and that two bodies never end overlapped, since these are
costly to get wrong. `duel-sim` must keep running.

### As built (slice 1)

Every standing body is solid to every other, both ways: the player, the
clone, the extra fighters, and in the match the other players' puppets.

- **One rule.** `Move.part(bodies, dt, { ease })` in movement.js. Each body
  is an upright cylinder (feet, radius, height); two that overlap are
  parted along the line between them, each giving by the other's heft over
  both. A body whose way back is blocked by the place gives nothing and the
  other takes it all (walking a body into a wall stops you). A body that
  went through the other's middle since the last frame, even clean through
  in one long frame, is put back on the side it came from. An overlap that
  was already there (a spawn, a teleport: a body moved more than 4 m in a
  frame) is eased apart at `body.ease_mm_s`.
- **Heft** (`Move.heft`, guesses): mass in kg (the build's weight plus
  everything held, worn and carried at full weight) × legs' drive (both
  legs 1, one 0.5, none 0.2, from the caps; × √(muscle ÷ 1000)) × footing
  (the grip under it: ice, snow, wet, oil). Equals stall chest to chest;
  the heavier walks the lighter back.
- **Radius** (`Move.bodyRadius`): `body.radius_mm` × √(weight ÷ the
  default body's), held to 0.85..1.2 of it. Height: the player's less its
  crouch, an npc's drawn top. Dead, limp and lying bodies don't block.
- **Page.** `solidBodies(dt)` in main.js runs once a frame right after the
  player's move (it replaces the old `blocker`, which only held the player
  off the clone). The npcs' own steps are parted on the next frame, so one
  may show up to a frame's step (about 3 cm) inside another for a frame.
  `window.duelSolid()`: a read-only test aid (each body's radius, heft, kg).
- **The match.** A page moves only its own body: it is blocked by the
  puppets and never pushes them (they give nothing). Pushing other humans
  waits for slice 2's server shoves. Between the player, the clone and the
  extras (one browser drives them all) pushing works fully.
- **duel-sim** parts its two bodies by `Move.part` too (default heft and
  radius each; it used to hold the clone off a fixed player and end its
  dash).
- **Knobs** (2): `body.radius_mm` 250, `body.ease_mm_s` 1500.
- **Test.** movement.test.mjs
  `two_bodies_never_end_overlapped_and_the_heavier_drive_wins`.

Seen on the page: the Knight-kit player (103 kg in all, but a slight body
with muscle 600, heft about 80) against the naked rung-1 clone (79 kg,
heft about 79) moves it at about half its walk: nearly equals. Walking
the clone into the portcullis stops both. Dashes into the clone never came
out the far side (ring and hall). Four fighters crowding the player stayed
apart (worst 2.7 cm, a frame's step).

Left for later: the clone's mind doesn't know it is being pushed (it just
finds itself moved); a pushed body is not slowed beyond the share it
gives; the parting runs on feet positions only (a body on a step above
another is still parted if their heights overlap).

### As built (slice 2)

Every landed blow shoves the body it lands on; the server judges it, the
page moves it.

- **Server** (`push.rs`, called at the end of `strike::apply_as`). For each
  body the blow went into: the momentum entering it (the start for the
  first, what the one before left for the next) × `push.blow_pm` ÷ 1000,
  ÷ the body's whole mass (`fall::mass_g`: build, held, worn, carried), along
  the level part of the blade's travel at the contact. When the travel is
  nearly straight down (an overhead cleave) the way is the striker's hands
  to the struck body's feet instead. A body named twice keeps the bigger
  shove; under 1 mm/s is dropped. A blow met at a weapon or shield pushes
  the body behind it: all of the blow when it stopped there, else what the
  guard took (unguarded: what the meeting took off it); a parry uses
  `push.parry_pm`. Two-handed thrusts and the shield shove add the
  striker's weight behind (`push.behind_mm_s` × its mass). Falls, spikes
  and landings push nothing (no shove when the strike was a fall).
- **Frame** `shove\n<body> <vx> <vz>` (mm/s), sent after the struck, lived,
  flailed and shot replies. In the match it goes only to the page that owns
  the struck body (`Match::shove`), and the move check adds a shove of the
  last 3 s to the fastest move it allows.
- **Page.** `Move.shove(s, v)` adds to `s.shove`; `Move.shoveStep` slows it
  at `push.drag_mm_s2` on the ground (not in the air, gone in water). The
  player's `Move.step` and the npcs' `Nav.stepBody` sweep it like any move:
  walls stop it (that axis ends), parting applies, a body shoved past an
  edge falls. `window.duelShoves()` (read-only aid: the last 20 seen).
- **Knobs** (4): `push.blow_pm` 6000, `push.parry_pm` 1500,
  `push.drag_mm_s2` 3000, `push.behind_mm_s` 300.
- **Tests.** push.rs `a_blows_shove_is_its_momentum_over_the_bodys_mass`,
  `a_body_named_twice_keeps_the_bigger_shove`; wire.rs's frame assert.

Measured on the page (distance ≈ v² ÷ 6):

| Blow | Struck | Shove | Distance |
|---|---|---|---|
| spear light thrust, two hands | naked clone, 79 kg | 2.36 m/s | 1.0 m (seen) |
| spear light thrust, two hands | kitted clone, 99 kg | 1.69 m/s | about 0.5 m |
| sledge heavy cleave | naked clone | 2.1 m/s | felled in place |
| sledge light slash | naked clone | 0.35 m/s | 1.5 cm |
| dagger light / heavy stab | naked clone | 0.09 / 0.26 m/s | 1 mm / 1 cm |
| gloves light cross | naked clone | 0.13 m/s | 3 mm |
| clone's sword, on my round shield | Knight, 103 kg | 0.36 m/s | 3 cm |

With `push.blow_pm` raised to 15000, a spear thrust (6.5 m/s) put the
clone over the walkway's moat opening: it fell onto the spikes and died
there. At 6000 the same thrust moves a kitted body about half a metre.

Guesses: the share (6× the momentum, so a thrust reads as a shove; real
momentum alone barely moves a body); the weight behind only for two-handed
thrusts and the shield shove; the guard's own `push_mm` still applies on
top of a guarded shove. Found: an npc doesn't step for about a second after
a hit (its flinch), so its shove shows late. Not checked: the shield
shove landing (my tries never reached the clone), the two-page match.
duel-sim has no server blows, so nothing is shoved there.

### As built (slice 3)

Whatever part of a swung weapon, or the arm behind it, meets a body
first is what lands.

- **What was there.** Every row already had zones over its whole length
  ahead of its base (the hand, or a sword's guard), hafts blunt (spear,
  glaive, mace, axe, sledge, pickaxe, morning star, torch). Nothing behind
  the base met anything (the grip, a spear's butt, the arm): the server
  swept base→tip only, and a voxel where no zone is is not met. The page
  found the contact the same way.
- **The whole weapon** (`strike::whole`, the page's `Cut.whole`). A
  clicked swing (not a live contact, a flail, a stomp, a shot, a throw, a
  fall; not a shield) meets with two zones more, put before the row's
  own: the grip (`-grip_mm..0`, blunt, `meet.grip_half_mm`), met on the
  weapon's line carried back; and the forearm (`meet.forearm_mm`, soft
  blunt, `meet.forearm_half_mm`), met on a segment of its own from the
  palm toward the elbow (`strike::arm_segments`, the page's
  `Cut.armBlade`): out of the hand's frame as the page holds the weapon
  (the forearm is 15° off the edge's way, toward the axis; GRIP and EDGE
  in attack.js). The edge is said at the first sample; at later ones it
  is turned as the axis turned. With no edge (the fists) the forearm runs
  straight back. Both meet with the thrown flat's area (1900). The stored
  rows are unchanged (no weight, frame or fixture moved).
- **First wins** (`meetings_in`). Per body, whichever meets it first, the
  weapon ahead of the base or the grip and forearm behind, is what lands:
  the other meets that body no more after that instant (both, at the
  same instant). The page tests the grip and the forearm too (`wholeOf`,
  `armNear` in main.js; `Bout.strikeLine`'s `env.meet`, `env.arm`), so a
  strike is sent when they touch first.
- **The flat** (`strike::flat_on`, `strike::flat`). The page adds a tail
  ` x ex ey ez` (`Attack.edge`: the hand's EDGE in the world, per mille;
  `0 0 0` for none) before ` e`. The server follows the first edged
  zone's middle from the first sample until it has moved 10 mm; that way,
  across the blade, turned more than `meet.flat_deg` from the edge: every
  edged zone lands blunt with its flat (as wide as its widest part, area
  1900, the thrown flat's rule). A thrust is never flat; an edge not
  across the blade within 15° is not believed (the edge leads).
- **Only lines with the tail.** A strike line without ` x` is judged as
  before (no grip, no forearm, no flat), so every recorded line and pin
  holds; the page always sends it now. Kept in `Winds::edge` (its Debug
  leaves it out when absent: the recorded digests hold).
- **Knobs** (4): `meet.forearm_mm` 260, `meet.forearm_half_mm` 40,
  `meet.grip_half_mm` 15, `meet.flat_deg` 45.
- **Tests.** strike.rs
  `a_blow_that_lands_with_the_grip_is_blunt_and_less_than_the_blade`,
  `a_blade_turned_flat_lands_blunt`.

Seen on the page (Page kit's broadsword, Knight's spear in one hand,
against the clone; what met first, from a server print since removed):

| Swing | Apart | Met first | Then |
|---|---|---|---|
| spear light thrust | 0.55 m | haft, blunt | haft only (75 voxels) |
| spear light thrust | 1.1 m | head, pierced | |
| sword light | 0.52 m | forearm | grip; no blade |
| sword light | 0.8 m, aimed high | blade, edge | |
| sword light | 1.0 m | blade, edge | |
| sword chop, edge turned 90° (line re-sent) | 1.0 m | flat, blunt | 998 voxels, none cut |

The keyed swings always lead with the edge, so a flat never came from the
keys alone; it was checked by re-sending a real chop's line with its edge
turned. Guesses: the forearm's length and thickness; the forearm met from
one edge said at the start; the grip and forearm only for clicked swings.
Not checked: the death report's words for these blows; the clone's own
close blows (its mind backs off before striking); live contacts.

### As built (slice 4)

A shove past a body's balance knocks it down; the server decides, the page
drops the body.

- **The rule** (`push::balance_mm_s`): the shove (mm/s) a body takes on its
  feet is `balance.base_mm_s` × (mass ÷ the default body's)^`mass_pm` ×
  (muscle ÷ 1000)^`muscle_pm` × legs (both 1, one `leg_pm`, none 0) ×
  grip^`footing_pm` × `swing_pm` mid-swing × `dash_pm` mid-dash (else
  `step_pm` mid-step) × `low_pm` crouched. Past it (`push::knocks`): down.
  Mass is `fall::mass_g` (all it carries and wears), legs the stand caps,
  muscle the build's.
- **What the page says** (`poise <body> <grip_pm> <flags>`, kept in memory,
  not stored): the server knows no footing of its own (ice, snow, wet, oil
  and blood are worked out on the page) and no swing before its strike
  line, so the page tells it: the grip under the feet (`footingAt`'s, in
  steps of 50) and flags 1 mid-swing (wind-up, hold, blow), 2 mid-step
  (moving over 0.5 m/s), 4 mid-dash, 8 crouched. Sent for every body the
  page drives (`tellPoise`, main.js, one rule) on a change, at most every
  100 ms. In the match the match keeps each body's (`Match::set_poise`), so
  another page's blow is judged by it.
- **Frame**: each `shove` line ends ` 1` when knocked down, else ` 0`
  (`wire::shoves`). The session judges after the blow; a body already limp
  or down (its posture) is not knocked again.
- **Page**: a knocked-down body (player, clone, extras; a puppet's own page)
  is a bad fall (`downFell`: limp `down.fall_ms`, then down, up as today),
  its ragdoll thrown on at the shove's speed with a tip that way
  (`downThrow`), so it slides or rolls on over an edge; the walker keeps
  none of the shove. `window.duelDowns()`: read-only aid, each body's state
  on the ground; `duelShoves()` rows carry `down`.
- **Knobs** (9): `balance.base_mm_s` 4200, `mass_pm` 500, `muscle_pm` 250,
  `leg_pm` 450, `footing_pm` 600, `swing_pm` 600, `step_pm` 850,
  `dash_pm` 400, `low_pm` 1300.
- **Test**: push.rs
  `the_same_shove_drops_a_body_off_balance_and_not_one_standing_firm`;
  wire.rs's frame assert.

Calibration (balances from the rule; shoves from slice 2's table, a 2h
spear thrust being mostly the striker's weight behind it, about 1.8 ×
the striker's kg ÷ the struck's):

| Body | Firm | Mid-swing | Ice (0.15) | One leg | Wet (0.6) |
|---|---|---|---|---|---|
| slight, naked (59.8 kg, muscle 600) | 3.26 m/s | 1.96 | 1.04 | 1.47 | 2.40 |
| default, naked (79 kg) | 4.26 | 2.56 | 1.37 | 1.92 | 3.14 |
| slight in the Knight's kit (107 kg) | 4.4 | 2.6 | 1.4 | 2.0 | 3.2 |

- 2h spear thrust from a 103 kg striker on the slight naked body: about
  3.1 m/s: stands firm; drops mid-swing, on ice, on one leg, wet.
- sledge heavy uncharged on the slight body: about 2.8 m/s (stands firm,
  drops off balance); charged (× up to 2.5 by `strike.charge_gain`) it
  drops it. A shield shove: the striker's weight (about 3.1 m/s) plus its
  face's blow: near the line, a hard one drops it (guess, not measured).
- On the Knight-kitted body the clone's blows came at 0.1 to 2.4 m/s
  (seen): under 4.4, so it stays up unless mid-swing and stepping.

Seen on the page (hall, Knight kit, the knob lowered to 40 and 150 to
make the page's weak one-handed spear knock): the clone went limp, lay and
rose; the clone knocked the player down ("A blow to your chest. You go
down.") and the player rose with a move key; the poise lines carried the
swing flag. Not checked live: ice and wet footing (the unit test covers
the rule; a hand-sent `poise` never met a landed blow), the shove carrying
a downed body over an edge, the match. duel-sim has no server blows, so no
knockdowns there.

### As built (slice 5)

The clone's mind (and the deathmatch bots', the same modules) knows the
edges and fights with them. Choices only: where it walks and which of its
own blows it prefers.

- **What it knew before.** Nav's map (walks, jumps, drops; the drop it
  lets itself take, `Nav.maxDrop`), Hazard's zones (spikes, ice, water,
  fire: what its way weighs, never a wall). Nothing about the target
  standing near a drop, nor its own back.
- **Edge sense** (`brink.js`, `Brink.sense`): from a body's feet along a
  way, a look every 0.25 m out to `clone.edge_look_mm` (4 m): the place's
  ground no more than a step up; a wall or parapet on the way ends it (no
  drop that way); a fall of `clone.edge_drop_mm` (1.5 m) or more, or spikes
  under it at any depth (Hazard's spikes zones), is a drop. Deadly: spikes
  1, else fall ÷ `clone.edge_dead_mm` (6 m), at most 1. About 16 ground
  looks; `Brink.around` tries 12 ways; looked again every 200 ms. It reads
  the place (Place.groundAt, Place.hits) rather than Nav's 0.5 m cells.
- **The mind** (`Brink.decide`, between WeatherMind and Hazard in main.js
  and duel-sim; Hazard still saves it after). Only with you within 6 m and
  on its level (1 m); not while fleeing, re-arming, taking, yielding or cowering:
  - **back**: its own back (away from you) within `clone.edge_back_mm`
    (1.5 m; twice that just after it was shoved) of a deadly drop: it steps
    1.2 m to a side or forward-side whose back is farthest from one, for
    0.7 s at least.
  - **round**: a drop within `clone.edge_drive_mm` (3 m) of you, not behind
    you: it walks to where the drop is behind you (by your side first when
    that is round you), only where a body stands on your level.
  - **drive**: the drop behind you (along its push, or within 40°): kept on
    that line at the feet's own distance (no circling off it), and stays
    in for the next blow (Feet's `knobs.press`, as at a weakened player).
  - **press**: you shoved within `clone.edge_press_ms` (1.5 s): in to its
    striking distance.
  - **Blows that push** (`pushy`, you within 1.5 m of the drop): Blade.plan
    tries the heavies and two-handed thrusts first, at the chest first and
    the disarm last (a heavy even with no opening, while its wind allows);
    Gear shoves with its shield every 2.5 s, guard or none, and takes two
    hands on a spear held in one with the other hand free.
- **Knobs** (7): `clone.edge_pm` 1000 (0 off), `clone.edge_drop_mm` 1500,
  `clone.edge_dead_mm` 6000, `clone.edge_look_mm` 4000,
  `clone.edge_drive_mm` 3000, `clone.edge_back_mm` 1500,
  `clone.edge_press_ms` 1500. The page keeps when each body last took a
  shove (`shovedAt`). `duelNpcs()` rows carry `edge`, `pushy`, `edges` (how
  often each kind began), `shoves`, `two`.
- **duel-sim**: `edgeTable` (printed after the hazards) in the hall
  (`arenaPlace(fresh, "hall.txt")`): four scenarios on the south walkway, on
  and off, a landed blow shoving the still player back at 2 m/s for a
  heavy, two-handed thrust or shield shove and 0.7 m/s for the rest
  (modelled: no server there). `duel-sim 40 8`, sword: you fell 4 / 8 / 8
  / 0 of 8 on (moat, round, court, back) against 0 of 8 off everywhere;
  blows landed toward a drop 61/61, 41/41, 24/24 on against 32/55, 37/92,
  58/89 off; its back near a drop 0 s on against 4.1 and 7.5 s off (moat,
  round); in `back` 1.1 s against 2.8 s. The hazard rows hold (the gate's
  lever 8 of 8; on the spikes 0 s); its back is watched only with you near
  and on its level (on the gatehouse roof it stepped about 37 s before).

Seen on the page (hall, naked player, a kitted clone with sword and round
shield; three tries at moat openings): it went round, then drive and press
each time; its shield shoves came at 2.4 to 3.3 m/s and knocked me down
twice (try 1 carried me 1.6 m to the opening's corner, try 3 east to the
edge at x 23.5); never over into the moat: the lying body stopped at the
edge. Try 2 shoved me along the edge, not over it (its shove's way is the
shield's travel, not the line between us). It stepped off the line when
its own back was to the edge (`back` began 13 times in try 3). The ring
(no DUEL_PLACE, Knight, rung 1) fought as before; no edges there.

Found: its pushing heavies cost wind and miss more close in (sim `moat`:
fewer blows than off over 20 s, more over 40 s). Not checked: the field's pit and ditch on the
page (the sense finds them: the ditch is 1.9 m, past the 1.5 m knob), the
court-side gaps on the page, the deathmatch (no bots yet), a fall into
the moat from a shove (the slice 4 ragdoll stops at the edge).
Guesses: every number above.

## 12. Not in this design

- Grabbing, holding, throwing or tackling a body.
- Dragging or pushing corpses.
- Bones through the skin from hard falls (a backlog item).
