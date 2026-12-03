# The armour stand (6d)

**Status:** approved by the owner 2026-12-02 ("Approve it"); all three slices
built, played and merged 2026-12-03 ("I've played - it all works! let's merge").

Project 6 in `docs/BACKLOG.md`, part 6d. It builds on the items design
(`2026-11-23-items-as-matter-design.md`, sections 16 to 19: the five suits,
the sixteen pieces, armour in the fight, the clone reading armour). Where
this document is silent, that one stands.

Lines marked **(owner)** are the owner's answers. Lines marked **(guess)** are
the designer's, for the owner to check. Everything else is left to the
builder.

## 1. What the owner asked for

- **(owner)** The pieces come from **a stand in the arena**.
- **(owner)** They are taken **piece by piece**, not as a whole suit.
- **(owner)** Putting a piece on is **instant**: taking it from the stand puts
  it on, as taking a weapon from the rack puts it in a hand. Walking to the
  stand is the only cost.
- **(owner)** A piece comes off in a fight **only when it is destroyed** (its
  voxels cut or smashed away, as now). Nothing is knocked loose, "for now".
- **(owner)** The stand holds **two of everything**: a set for each body, so
  neither can deny the other.
- **(owner)** **The clone uses the stand**: it dresses at the start, choosing
  pieces by how it reads your weapon, and goes back mid-fight when it has the
  time, as it judges the weapon rack.
- **(owner)** **The menu's suit picker stays in the menu**: you can start
  already dressed, or use the stand.

## 2. Goals and non-goals

Goals
- Each body has its own stand holding every piece of the four suits.
- Either body takes a piece by standing at it and holding E. The piece goes on
  at once, and the piece it replaces goes back to the stand.
- The clone dresses at its stand and comes back to it.

Non-goals
- Pieces knocked loose, cut straps, pieces on the floor, picking pieces up
  (on the side list).
- Time to put a piece on.
- Repair. A damaged piece stays damaged until the stand is refilled.
- Taking from the other body's stand.

## 3. What the stand holds

- **Two stands, one for each body** **(owner: two of everything)**. Each holds
  every piece of cloth, mail, light plate and heavy plate that the suit has:
  - plate has all ten kinds: helmet, gorget, cuirass, fauld, upper arms,
    forearms, gauntlets, thighs, shins and boots;
  - mail and cloth have eight, with no gauntlets or boots. Mail's legs are its
    cloth hose.

  That makes 36 kinds per body.
- **Pairs go together** **(guess)**. Left and right are taken as one: both
  upper arms, both gauntlets, and so on. "Piece by piece" then means kind by
  kind, as the clone's roll already counts them.
- **Built for its body.** A stand's pieces are made from its own body's
  voxels, as worn armour is now. Each suit is built whole and its pieces are
  hung on the stand, so seams and rims look as they do on a whole suit. A
  mixed outfit shows each piece's seams as its own suit would have them.
- **Refilled** **(guess)**. The player's stand is refilled whenever the player
  is written fresh (R, the chooser, a body reshaped from the menu). The
  clone's stand is refilled whenever the clone is (its respawn, R, a reshape).
  A refill makes every piece new and puts every piece back, including what
  was worn. Between refills a piece put back keeps its damage, and a destroyed
  piece is gone.

## 4. Where it stands and how it looks

- **(guess)** Each body's stand is four plain mannequins, one per suit, wearing
  that suit, along a side wall of its own half: the player's on the −x wall
  near the player's spawn, the clone's mirrored on the +x wall. Each mannequin
  is a dark post with a head and shoulders. The pieces hang on it where they
  would sit on the body, so a full mannequin looks like the suit standing
  empty.
- An empty place on a mannequin is simply bare. You can see at a glance what
  each body has taken.

## 5. Taking and putting back

- **Hold E at a mannequin** (within the rack's reach, facing it) takes the
  piece you are aiming at.
  - **(guess, the open point)** The rack aims by where you stand and face,
    horizontally, so it cannot tell pieces one above another apart. The guess
    is that, at a mannequin, the camera's look up or down picks the piece from
    head to feet, and the aimed piece is lit while you are in reach. In the
    overhead camera, where you cannot look up or down, each hold takes the
    next piece down from the top that you do not already wear from that suit.
- **It goes on at once.** If you already wear a piece of that kind, that piece
  goes back to its own place on your stand in the same moment, damage and
  all. This works like the rack's swap.
- **Taking off.** Hold E at a piece you are wearing, at its empty place on
  your stand, and it goes back.
- **The menu.** The menu's suit buttons and the chooser's suit step dress the
  body from its stand. The stand is refilled first, then the pieces of that
  suit are taken from it. "Start already dressed" and "use the stand" are then
  the same pieces, and the stand shows what was taken.
- **Hands** are not needed and nothing held is given up. The burden is as now,
  by what is worn.
- **The clone's respawn roll goes** **(guess)**. A new clone starts bare and
  dresses at its stand. The menu can still dress it.

## 6. The clone at the stand

- **At the start** **(owner)** the clone walks to its stand before it engages
  and takes its pieces, kind by kind, choosing by your weapon.
  - **(guess, the rule)** For each kind, it takes the lightest suit that your
    weapon's head would not get through there, as it reads it (`Blade.through`,
    the same rule its weapon choice uses). If none stops it, it takes the
    lightest that helps at all, or none.
    - Against a sword that is mostly mail, since mail turns a cut.
    - Against a mace it is plate, since mail passes a blunt blow.
    - Against your spear it is plate, unless your body is strong enough for
      your spear to go through plate.
  - **(guess, the weight)** Heavy plate is taken only where light plate would
    not stop you, since its weight slows the clone.
- **Mid-fight** **(owner)** it goes back when it has the time, judged as it
  judges the rack: you are far off or hurt. Its reasons to go are your weapon
  changing, or a piece it relies on being destroyed.
- It can never take your pieces, and you can never take its pieces.
- **A knob**, `clone.stand` (1000). At 0 the clone ignores the stand and
  spawns with its rolled suit, as before 6d.

## 7. Build, in playable slices

1. **The stands and the player.** Both stands are drawn and filled. The player
   takes, swaps and puts back pieces with E. The menu and the chooser dress
   from the stand. The clone's roll still dresses the clone in this slice.
2. **The clone dresses at the start.** The clone spawns bare and dresses at
   its stand by the rule in section 6. The duel simulator gets a stand.
3. **The clone goes back mid-fight**, and the simulator's numbers are measured
   before and after.

## 8. Constraints

- One rule for both bodies: one take, swap and put-back on the server, used
  by the player's E and by the clone.
- One transaction for each take.
- A new `Place` for a piece on a stand moves the format on. The stored arena
  is moved aside.
- No pinned fixture is re-recorded without the owner's word. The clone's roll
  test changes only if the roll itself is removed, and at `clone.stand` 0 it
  stays.

## 9. Done means

The owner can walk to the stand, put on a plate helmet, mail and cloth hose
one piece at a time, and swap the mail for plate. The owner can watch the
clone dress for the weapon they hold, and come back to replace a destroyed
piece.

## 10. Side list (set aside)

- Pieces knocked loose by a heavy blow or a cut strap, lying on the floor,
  picked up by either body. **(owner)** "only when destroyed is fine for now".
- Time to strap a piece on, with hands busy, interrupted by a blow.
- A stand that refills on its own, or never empties.
- Taking from the other body's stand to deny it.

## 11. What was built: slice 1

Plan: `docs/superpowers/plans/2026-12-02-stand-1-stands-and-player.md`.
Where this section and the sections above differ, this one is what the code
does.

**The server.**
- A piece on a stand is an item in `Place::Stand { body, suit, piece }`.
  Format 58: the stored arena is moved aside.
- Each body's stand holds 56 items: plate's sixteen pieces twice (light,
  heavy), mail's and cloth's twelve. Left and right are separate items, taken
  together.
- **Made when first worn.** A piece that was never worn has no stored voxels.
  Its voxels are exactly its suit built whole for that body (`armour::build`
  with `whole(suit)`), so they are made when it is first put on (cached per
  shape and suit). Storing about 20 000 voxels per body at every R cost
  seconds in every test that resets. The browser is still sent a hanging
  piece's voxels as any item's (frame 5), made on the server for the wire
  (`session::fresh_sends`). A piece put back keeps its stored voxels.
- **Ids.** Stand pieces take ids from `armour::STAND_FIRST` (1 048 576) up.
  The weapons', rolls', debris's and a respawned clone's item ids do not
  move: the other allocators look below it (`items::top_id`).
- **The take**, `armour::don(db, body, suit, piece)`, one transaction, for
  either body (the clone will use it in slice 2):
  - what of that kind hangs on the body's own stand (both sides of a pair)
    is put on at once;
  - any piece of that kind it wore goes back to its own place on its own
    stand, damage and all; a piece with no voxels left is gone;
  - with nothing of that kind hanging, a piece of that kind and suit that
    it wears goes back (taking off);
  - the `suits` row follows what is worn;
  - refused when the body is dead or unconscious, the suit has no such
    piece, or nothing hangs and nothing of it is worn. There is no way to
    name the other body's stand.
  - Not refused while a strike recovers or a stow is being made (the swap
    is). Hands play no part.
- **Refill** (`armour::refill`, inside `armour::dress`): what the body wore
  goes, a stand piece that was ever worn goes, and every missing piece hangs
  new. A stand that is full and unworn is left as it is, so an R that changes
  nothing writes nothing. `dress` then takes the pieces the body's `suits`
  row names from the fresh stand. Every place that wrote a body fresh
  already called `dress`: the menu's and the chooser's suit, the chooser's
  body, a reshape from the menu, the clone's respawn. R now refills the
  clone's stand too, and the first spawn fills both.
- **R keeps the player's suit.** Section 3 says a refill puts back
  what was worn. R still dresses the player in its `suits` row, as before
  6d, from the refilled stand. So an R keeps what you wear, made new.
  **(owner, 2026-12-03)** "R behavior is fine - remember this is a debug
  environment, being left bare is fun." Played slice 1: "everything feels
  good after playing".
- The clone's respawn still rolls its suit (as section 7 says for this
  slice), and the pieces are taken from its own refilled stand. The corpse
  keeps the dead clone's pieces.

**The wire.**
- `don <body> <suit> <piece>`: body 1 or 2, suit 1..4, piece 0..15 (either
  side of a pair). Counted with the swaps' rate. A refusal is `don: <why>`,
  shown over the HUD as a refused swap.
- The `floor` frame gains a `stand` block after `armour`: one
  `<body> <item> <suit> <piece>` line per piece hanging.

**The browser** (`stand.js`, new, in `page.rs` FILES).
- Four mannequins per body, 0.9 m apart, 0.6 m off the wall: the player's on
  the −x wall centred on z = −4, facing +x; the clone's mirrored on the +x
  wall around z = +4. From the player's end: cloth, mail, light plate, heavy
  plate. They block nothing: a body walks through them.
- A mannequin is a dark post from the floor to the neck, a shoulder bar and a
  head, with each hanging piece drawn from its voxels where it sits on the
  body. Drawn whatever the overhead camera hides (unlike the rack).
- **Aiming.** Within the rack's reach (1.6 m) of one of your own mannequins,
  facing it within 50°, the nearest mannequin is the one. Where your look
  (eye and camera, pitch and yaw) meets its middle plane picks the piece
  whose middle is nearest, up and down and left and right. The piece is lit.
  A bare place of a piece you wear from that suit can be aimed at: E takes
  it off. In overhead each hold takes the next piece down that still hangs.
- **E.** Hold E for half a second (the rack's hold). One take per hold. If
  the rack or a weapon on the floor is nearer, E goes there instead.
- Hint over the HUD: "hold E: put on the light plate helmet", "hold E: take
  off …".

**Keys:** none new. E at a mannequin; the ` menu's suit buttons and the
chooser's suit step as before.

**Tests.** Rust: `armour::tests` (a fresh arena fills both stands, a take,
a swap with damage kept, take-off and a destroyed piece, only one's own
stand, the menu and R dress from a refilled stand, the respawn),
`session::tests::the_stand_lines_and_a_fresh_pieces_voxels`, `wire` parse
of `don`. Client: `test/stand.test.mjs` (places, reach and facing, the aim
from head to feet and left to right, take-off, overhead, the model, the
matrix, the error), `item-models` (the `stand` block). Changed, not
pinned: `arms::format_version_was_bumped` (58), the `bodies` items count
(it leaves out the stands' pieces), `tests/server.rs`
`items_are_sent_to_a_browser_that_asks` (the 112 fresh pieces and the
`stand` block). Full runs: Rust lib 1000 passed, 42 ignored; server 80;
client 1461. `a_spawn_brings_a_new_clone_after_a_kill` failed once in
three on this branch and once in three on main (the known intermittent).

**Not checked.**
- Played only briefly in a headless browser pane: the mannequins drawn, a
  helmet and upper arms put on and taken off by aiming, the overhead hold,
  the menu's mail emptying the mail mannequin. Not played in a fight.
- Not checked with a reshaped or named body (the mannequins use the default
  anatomy's origins; a bigger body's pieces sit wider on the same post).
- With two mannequins in reach the nearer one is aimed at, not the one
  looked at.
- A growth re-form of the body does not refill the stand; unworn pieces are
  then made for the new shape when taken, as the browser is sent them only
  when the stand's items change.

## 12. What was built: slice 2

Plan: `docs/superpowers/plans/2026-12-03-stand-2-clone-dresses.md`.
**(owner, 2026-12-03, after playing)** "this all works well".
Where this section and the sections above differ, this one is what the code
does.

**The knob.** `clone.stand` (1000, 0..1000). On, a new clone spawns bare
and dresses at its own stand. At 0 its respawn rolls its suit exactly as
before (`armour::spawn_suit`; the draw from the session's rolls does not
move). R already left the clone bare with its stand refilled, at either
setting.

**The choice** (`Dress.choose`, in `dress.js`, new, in `page.rs` FILES).
For each of the ten kinds it looks at your weapon's blows as its gear
tries them (light and heavy, five moves, `Attack.variant`) and asks
`Blade.through` of each suit's piece there, with your muscle for the
spear.
- **(guess)** A piece "stops" your weapon when at most half its blows get
  through. Without this, mail would never stop a sword, since a sword's
  stab gets through mail.
- **(guess)** It takes the lightest that stops it. Else the lightest that
  helps: fewer blows through than bare, **or plate against a blunt head**.
  The clone's reading lets a blunt head through everything, so without
  this a mace would get nothing, against section 6.
- What that gives (head to feet: helmet, gorget, cuirass, fauld, upper
  arms, forearms, gauntlets, thighs, shins, boots):
  - sword: mail, mail, mail, mail, mail, mail, then light plate gauntlets,
    thighs, shins and boots (mail has no gauntlets or boots, and its legs
    are cloth);
  - mace, and bare fists too: light plate everywhere;
  - spear or dagger: heavy plate helmet (light plate's face is open), no
    gorget (a thrust finds every gorget's seam), light plate elsewhere;
  - spear from a muscled body (2000): heavy plate everywhere, no gorget;
    from muscle 4000: nothing at all, since nothing stops it or helps.
- It reads your right hand's weapon, as its gear does. Bare, the fist.

**The trip** (`Dress.decide`, between Pace and Gear).
- **When.** A new clone (respawn, R, the chooser closing, P back to
  fighting) that is seen bare, with pieces on its stand, within a second.
  A clone that wears anything (the menu dressed it, or the roll at 0)
  does not go. Only at the start in this slice.
- **The walk.** Nearest mannequin first, head to feet on each. It runs to
  a spot 0.9 m in front of the mannequin and turns to it. It takes only
  when `Stand.nearest` names that mannequin: the player's reach (1.6 m)
  and facing (50°).
- **The take.** The same `don 2 <suit> <piece>` the player's E sends. No
  hold, as at the rack (its rack takes are sent once in reach). One at a
  time: it waits until its worn pieces show the take, or a refusal, or
  1.5 s (that kind is then given up). Takes are at least 0.3 s apart, to
  stay under the server's swaps rate (4 a second, shared with yours). A
  refusal of the clone's goes to the console, not the HUD.
- **If you change weapons** while it dresses, it re-chooses and swaps
  what it already took.
- **The break-off rule.** It stops for good, keeping what it has on, when
  it sees you swing from within your reach of it plus 0.5 m, or when it
  gets a new wound. It gives the trip up after 30 s. While its feet are
  not fighting (evading, helpless, re-arming) the trip waits.
- With `clone.show` on, the HUD says "to its stand: the mail helmet".

**The simulator.** The clone's stand where the game has it, full. A `stand`
knob, 0 by default, so every row is as before (`duel-sim.mjs 40 8`
compared line by line with the branch tip: the same). `DUEL_SIM_STAND=1`
runs at 1000 and adds a `stand:` detail line. Its `don` is modelled as the
server's take, 100 ms later. The player there always holds a broadsword
(a spear from 5 s in `rackswap`).

**Measured** (40 s, 8 seeds, stand 0 → 1000; the scripted player holds a
broadsword; worst seed's first blow):
- still, clone with a sword: first blow 2.6 s → 14.2 s; landed 82 of 82;
  dressed by 5.1 s; wore mail and light plate legs and hands.
- still, clone with a mace: 2.7 s → 15.3 s; landed 62.
- wallside (the clone starts near its stand): 2.7 s → 7.3 s.
- rackswap (you take a spear at 5 s, mid-dressing): it re-dressed into
  heavy plate helmet, mail gorget (kept), light plate elsewhere; 15
  takes; dressed by 6.6 s.
- In every scenario it dressed in 3 to 7 s. Most of the delay is the
  walk back: it comes back at its walk, not its run.

**In the game** (a server on 8099, the page in front): after R the clone
ran to its stand in about 2.5 s, took all ten kinds against a sword in
about 3 s more, then walked back.

**Keys:** none new. To try: hold a sword, press R, watch the clone go to
its mannequins on the +x wall. Then try a mace, and a spear; swing at it
while it dresses. Set `clone.stand` 0 in the ` panel to have the old
rolled suits back on respawn.

**Tests.** Rust: `armour::tests::a_new_clone_spawns_bare_by_its_full_stand_unless_clone_stand_is_off`;
knob counts 239 → 240. Client: `test/dress.test.mjs` (the choice for
sword, mace, spear weak and strong, dagger, none; what it wants; off at 0;
a dressed clone stays; the walk; the take at the mannequin, one at a time,
the gap, a refusal; the break-off; the simulator).
Full runs: Rust lib 1001 passed, 42 ignored; server 80, with
`a_spawn_brings_a_new_clone_after_a_kill` failing in 3 of 5 full server
runs here (it passed 3 of 3 alone; slice 1 saw it fail 1 in 3 on this
branch and on main). Not compared on the branch tip this time. Client 1471,
the corpses timing test failing once under load and passing alone. Swing
keys: all pass.

**Not checked.**
- Not played in a fight by a person. The browser run was headless, the
  player standing still.
- What it wears weighs nothing in the simulator, so the burden of plate
  on its walk and dash is not measured there (the game does burden it).
- The break-off on a wound uses the browser's wound list; a blow that
  wounds nothing (turned by armour, a bruise only) does not break it off
  unless it saw the swing.
- A menu-dressed clone mid-trip keeps dressing over what the menu gave.
- With your weapon in the left hand only, it reads you as bare-handed.

## 13. What was built: slice 3

Plan: `docs/superpowers/plans/2026-12-03-stand-3-clone-goes-back.md`.
**(owner, 2026-12-03, after playing)** "it all works!"
Where this section and the sections above differ, this one is what the code
does. Client only: no server change, no format change, no new knob.

**Its reasons** (`Dress.decide`, once the start is over).
- **Your weapon.** Its choice by your weapon (the slice 2 rule) is no longer
  what it last looked at. A weapon that gives the same choice is no reason
  (a mace for a morning star).
- **A piece lost.** A kind it wore is gone from what it wears (destroyed).
  A pair counts as worn only while both sides are.
- A reason is held 10 s (`Gear.SEEN_MS`, the rack's). It is a trip only if
  there is something to take: a kind whose choice is not what it wears,
  and that hangs on its stand.
- **(guess)** A destroyed piece's own suit is gone, so for that kind it
  falls back by the same rule to the suits it still has. Against a sword
  that is the heavy plate helmet (light plate's open face does not stop
  a sword) and light plate for the cuirass. Heavy plate can then be taken
  where light plate would have done, if light plate is gone.
- It takes only those kinds. What it chose not to wear (the spear's
  gorget) it does not take off.

**The time.** The rack's rule, now shared (`Gear.there`, `Gear.yours`): its
run to the nearest of the mannequins it needs, along them, and 0.5 s a take
(`Gear.TAKE_S`) must be no more than the time you need to come within your
reach of the nearest one, at the fastest pace it has seen you move lately
(at least your walk). "Far off" is your distance to its stand; "hurt" is
only what slows your pace. Nothing else about your wounds is read. A downed
player is not a reason to go by itself.

**When.** Only from the fight (not evading, helpless or re-arming), not in
its own swing, and not while its gear is on a rack trip or has its shield on
its back. Going uses the reason up.

**Rack and stand.** The stand is judged first each frame (Dress runs before
Gear). A stand trip does not start while a rack trip runs. While it is at the
stand its gear waits, so its gear only sees your new weapon after, and
judges the rack then. So when both are wanted at once, it is the stand
first, then the rack if there is still the time.

**The trip back** is the start's: the walk, the take `don 2 <suit> <piece>`,
one at a time, 0.3 s apart. Break-off as in slice 2 (your swing from within
your reach plus 0.5 m, or a new wound since this trip began; given up after
30 s). After a break-off it fights in what it has on, but a new reason can
send it again. With `clone.show` the HUD says "back to its stand (you
changed weapons): the light plate cuirass".

**The simulator.** Three new scenarios. `standswap`: at 15 s you take up a
mace and walk to the −x wall by your own stand. `standstay`: the mace at
15 s, you stay. `standlost`: at 15 s its helmet and cuirass are destroyed;
you stay with your broadsword. A `back:` line counts its trips back.

**Measured** (`duel-sim.mjs 40 8`). At stand 0 every old row is the same as
on the branch tip, line by line; the three new scenarios add rows. At stand
1000 every old row is the same too (no old scenario gives a reason), with
"0 trips" on the `back:` line. The new scenarios at stand 1000:
- `standswap`: it went back in 8 of 8 seeds (7 with the zweihander, 1 with
  the sledgehammer, which is slow), 0.8 to 3.7 s after you changed, took
  the six light plate kinds and ended all in light plate. With a sword it
  landed 26 blows in 8 seeds (you walk away, so it lands few anyway).
- `standstay`: no trip in any seed. Six takes near you is not the time.
  It keeps the mail and lands 85 (sword).
- `standlost`: it went back at once (15.0 to 15.6 s) in 8 of 8 seeds for
  every loadout but the two heavy two-handers (zweihander 1 of 8,
  sledgehammer 0): two takes is a short trip. It wore the heavy plate helmet
  and the light plate cuirass after. Sword: landed 59 (85 when nothing is
  lost: the trip costs it blows).

**Keys:** none new. To try: take a sword, let the clone dress (mail), then
walk far off to your own end and change to a mace at the rack. Watch it run
back and put on light plate. Then stay close to it and change weapon: it
should not go. To see a lost piece, cut its mail helmet away and step back.
With `clone.show` on the HUD names each take. `clone.stand` 0 still turns
the stand off entirely.

**Tests.** `test/dress.test.mjs`: the reason is held as long as the rack's;
your weapon → the six changed kinds; nothing changed → no trip; a piece
destroyed → that kind, falling back, and half a pair; the time by Gear's own
rule (near you no trip, held, then far off it goes; dropped after 10 s);
not during a rack trip or out of the fight; off at 0; the takes on the trip
back and the break-off on a wound; the simulator's three scenarios. Client
1480 passed (the corpses timing test failed once under load with the
simulator running and passed alone, then the whole suite passed). Swing
keys: all pass. Rust not touched, not run.

**Not checked.**
- Not seen in the game. A server on 8099 served the page; it loaded with no
  console errors and the menus worked, but I did not get the clone to come
  back on screen.
- The time rule counts 0.5 s a take, as the rack's. The real take waits on
  the server's answer and the 0.3 s gap; not measured.
- What it wears weighs nothing in the simulator, as in slice 2.
- With your weapon in your left hand only, it still reads you as bare.
- A menu that dresses the clone bare mid-fight would read as pieces lost.
