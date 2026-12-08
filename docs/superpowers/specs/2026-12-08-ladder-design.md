# The opponent and the loop: the ring and the ladder

**Status:** approved by the owner 2026-12-08 ("approve"), every call as written. The shape comes from the
owner's own answers. Lines marked **(call)** are the designer's choices, for
the owner to check.

This is project 9 in `docs/BACKLOG.md` ("the opponent and the loop"), the last
unworked project. The backlog listed five ideas: temperament from stats and
pain, a run of harder enemies with a count, mercy, the clone adapting to armour
and pressing while you heal, and a punching-bag menu. The owner answered seven
questions on 2026-12-08. This design is built around those answers.

Map (the owner's sketch): `assets/2026-12-08-ring-map-owner.png`.

## 1. The owner's words

> 1. The loop will vary depending on the game mode. while we're still firmly
> located in a prerelease/debugging phase, I'd like for the default debugging
> loop to remain simple and allow me to maximally test the game's mechanics. I
> think at this point, I'd like to set the plain square arena as our primary
> debugging environment once again, and center a new loop around this
> environment. Basically, I imagine the game loop going like so: Select
> woman/man physique, start off with a slight frame. Once selected, you are
> thrown into the square arena with an opponent approximately your same
> stature/stat makeup. opponent should be randomly armed. A fight occurs, and
> you either win or die. if you win, the player is given access to an area
> outside of the arena where they can re-arm, sharpen weapons, select new
> weapons, and so on. Once a player has made their preparations, they can
> re-enter the arena to fight the a new opponent with higher stats, randomized
> loudout, etc. the loop continues until the player dies, there is no end to
> climbing the ladder of improved enemies. In addition to weapons and
> equipment in the 'staging' area, I'd like to create an anvil-like terminal
> that gives the player the ability to distribute stats they are awarded after
> each win. stats grow naturally as a result of performing certain actions,
> but this terminal gives the debugger player some control over how they
> evolve. allottable stats should be a set amount for each win, and can
> accumulate across wins if a player chooses not to spend the points. scars
> and visual damage accrue after very battle. if the same equipment is worn,
> its damage persists too, blood spatters remain on the player's weapons. I've
> attached a map of the modified debugging arena - the central square is the
> same level as before, and a "C-shaped ring exterior to the main arena houses
> equipment, which is intended to be the blue bars along the walls. the green
> and red x represent the player and enemy spawn points.
> 2. all three, hewing to my loop description above
> 3. yes, temperament should be dynamic
> 4. yes to all of this, i love the idea of spared enemies returning to their
> staging half of the arena, mending up, then returning to fight again
> 5. yes
> 6. the mode I described in #1 should be the central fixture of the game loop
> for now, as we debug, basically a melee arena dueling battler. We should
> build an elongated variant of this arena for firearm battles. a third
> environment can be the no-enemy practice arena. We can keep the current
> ruin/field on ice for later, I want to work with sparer/more minimal
> environments for now to focus on battle dynamics
> 7. see my first answer as to rewards - the main reward is a moment of
> reprieve between battles in the staging area on each half of the square
> arena.

Questions 2 to 5 as they were put (all answered yes): (2) the ramp climbs the
clone's mind (skill), its kit (armour, better weapons) and the kind mix;
(3) temperament is worked out each moment from the body; (4) a pleading clone
left alone yields and leaves, and later comes back scarred and grown; (5) your
bandaging, stagger and blindness become openings the clone reads.

## 2. In short

- **The ring** becomes the default place. It is the old 24 m square room at
  the middle, with a walled ring around it. The ring is cut into two C-shaped
  halves: yours on the south, the opponent's on the north. Each half has its
  own racks, stands, whetstone and anvil, and yours has the terminal. Each
  half opens onto the square through a gate.
- **The ladder** is the loop. You pick man or woman and start slight. Bout 1
  begins with you and an opponent of your stature on the marks, the opponent
  randomly armed. Win and your gate opens for a reprieve in your half. Ring
  the bell and the next, stronger opponent walks in. It goes on until you die.
  There is no last rung.
- **The terminal** spends the points each win awards, and unspent points are
  banked.
- **Lasting marks:** scars, worn damage and blood on your weapons carry from
  bout to bout.
- **The opponent:** each rung raises its figures, skill, kit and kind. Its
  temperament is worked out every moment from its body and the fight. It
  presses when you bandage, stagger or are blinded.
- **Mercy:** a pleading opponent you leave alone yields, walks off to its
  half, mends there, and comes back later.
- **Places:** the ring (melee) now, a long ring for firearms later, and a
  practice ground with no enemy later. The field and ruin go on ice.
- **1:1 holds.** The opponent lives under every rule you do: the same points
  per win, the same terminal rule, the same regrowth, the same reprieve.

## 3. Goals, non-goals, anti-goals

Goals
- One simple loop that puts every mechanic in front of the owner, bout after
  bout, in a sparse place where the fight is the only thing happening.
- Each bout harder in ways you can see: bigger bodies, better kit, sharper
  play, stranger kinds.
- A real breather between bouts, with everything you need within a few steps.

Non-goals (for now)
- The long firearms ring and the practice ground get their own designs. This
  one only leaves room for them (section 11).
- Weather, mobs and several enemies at once.
- Any reward beyond the reprieve and the points: no gold, no shop, no
  unlocks, no carry-over between runs except the best-runs list.
- A yield for the player (see the open questions).

Anti-goals
- A difficulty that is only hidden numbers. Every step of the ramp shows in
  the body, the kit or the way it fights.
- A menu between bouts. The reprieve is a place you walk around in, and the
  terminal is a thing in it.

## 4. The place: the ring

Built as a place plan (the same text format as `Place.FLAT` and the field),
so it needs no new engine work. The north–south axis follows the sketch.

- **The square (call):** the old room unchanged: 24 m by 24 m, the same floor
  height, stone walls 4 m high. Every number the duel simulator printed for
  the old room still holds inside it.
- **The ring (call):** a corridor 6 m wide all round, behind an outer wall of
  the same height. The whole place is 36 m by 36 m, smaller than the field
  (64 m), so it should cost less each frame. Two walls cross the ring at
  the middle of the east and west sides and cut it into two halves (the
  sketch's short black lines).
- **Gates (call):** one in the middle of the square's south wall (yours) and
  one in the middle of the north wall (the opponent's), each 4 m wide. A gate
  is a portcullis, the hazards' mechanism (`mech`), raised and lowered by the
  loop, not by a lever. Through a lowered gate you can see and hear, but not
  pass, cut or shoot. It is iron bars, so a thrown knife or an arrow goes
  through the gaps and a body cannot.
- **Marks:** your mark 5 m south of the centre, the opponent's 5 m north (the
  sketch's green and red crosses), each facing the other.
- **Your half, the south (call; the sketch's blue bars):** along the outer
  south wall, the weapon rack (every melee weapon and shield, the thrown
  knives and javelins, packs, the loose arrows' bundle). On the south-west
  wall, the armour stand (mannequins as today). On the south-east wall, the
  whetstone, the anvil and the terminal. The bandage refill sits on the
  rack, as now.
- **The opponent's half, the north:** the same, mirrored, without a
  terminal: the opponent spends its points by rule (section 7). That keeps
  the racks 1:1. Either body may still take from either half, as today, but
  during a bout the gates keep both bodies in the square.
- **What goes on ice:** the field, the ruin and its hazards stay in the code
  and can be chosen from the ` panel (`place` row). The page opens in the
  ring. Bows and guns leave the ring's racks (section 6).

## 5. The loop: the ladder

Each step below says what the page and the server do. The server stays the
judge: it holds the rung, the gates and the bout's state.

1. **Choose.** The chooser offers man or woman. Both start with the slight
   build: frame small, muscle low, fat low (the stats design's "Slight"),
   whatever the chooser offered before. The other named builds stay in the
   ` panel for testing. R still resets everything and opens the chooser.
2. **Bout 1.** You stand on your mark and the opponent on its mark, both
   gates down. The opponent is rung 1 (section 6): slight like you, man or
   woman at random, randomly armed. The fight starts at once, as now.
3. **The bout ends** in one of three ways:
   - **You die:** the death screen, then the run's report (section 9). R
     starts again.
   - **The opponent dies:** its corpse stays where it fell, as every corpse
     does. It is a win.
   - **The opponent yields** (section 8): it drops what it holds and walks
     out through its gate. It is a win.
4. **Reprieve.** On a win, the points are awarded (section 7), you regrow
   with scars (stats slice 4, unchanged: cut flesh returns as scar, severed
   parts stay lost), and your gate rises. Nothing hurries you. You can loot
   the corpse in the square, walk into your half, take weapons, armour, packs
   and bandages, hone and beat out your weapons, and spend points at the
   terminal. There is no timer **(call)**.
5. **The bell.** Inside the square, beside your gate, hangs a bell. E at it
   **(call)** lowers your gate behind you (once you are in the square), and
   after 3 s the opponent's gate rises and the next opponent walks in from
   the north half to its mark, then fights. A bell rather than "step through
   the gate" lets you loot the square without starting a bout.
6. **And again,** a rung higher, until you die. No last rung.

The page shows the rung small in a corner ("rung 4") **(call)**, and the
arrival note names the opponent as it does now.

## 6. The opponent: the ramp

Each rung climbs on three things at once, on one dial: `ladder.ramp_pm`
(1000 = as described, 0 = every rung is rung 1, so the ladder can be pinned
for a test).

- **Its body.** Rung 1 is the player's starting build: slight, man or woman
  at random **(call)**. Each rung it gains the points a win would give, and
  spends them by the terminal's rule, so at rung n it has the figures a
  player would have after n − 1 wins spent by that rule (section 7). Its
  growth through use and its regrowth with scars work as yours do.
- **Its mind.** `clone.skill` climbs from 2 at rung 1 to 10 at rung 9 and
  stays there **(call)**: it reads your swings sooner, parries tighter and
  leads a mover better. The knob becomes the ladder's floor, so the owner
  can still set it.
- **Its kit.** Randomly armed from the melee rack each rung (one-handed and
  shield, two weapons, one two-handed, the spear, fists and gloves; thrown
  knives or javelins on the side sometimes). Armour starts at none on rung 1
  and adds pieces by chance with the rung: about one more piece every rung,
  light first, then mail, then plate, up to a full suit by about rung 8
  **(call)**. It goes to its half's racks and stands between bouts as its
  mind already does.
- **Its kind.** Humans and women only on rungs 1 to 3; orcs join from rung
  4; the undead, skeleton and automaton from rung 6, at today's weights from
  there **(call)**.
- **No bows or guns in the ring (call).** The owner called it a melee arena
  duelling battler, and the long ring is for firearms. Thrown weapons stay
  because they come back to hand play.

## 7. Points and the terminal

- **Points (call):** each win, by death or yield, awards
  `ladder.points_per_win` (3). Unspent points are banked with no limit and
  shown on the terminal.
- **What a point buys (call):** one step of muscle, endurance or speed, each
  step 4 % of that figure's slight base. Frame and fat are not for sale,
  because they change the body's size and the owner chose to start slight.
  Allocated steps sit outside the growth-through-use cap of one life, so the
  ladder can climb without end, but the figure's overall range still holds
  (the herculean body's figures at most). Growth through use goes on under
  its own cap on top.
- **The terminal** is an anvil-shaped stone on the south-east wall. E at it
  opens a small panel, like TAB's doll: the three figures, banked points, +
  and −, and Done. Points are only spent at Done. The body re-forms at once
  on Done (the same re-form as after a kill), so you see the muscle come in.
- **The opponent's rule (1:1):** it spends every point as soon as it has
  them, by its kind's lean (orc and automaton favour muscle, skeleton and
  undead speed, humans and women spread evenly, with some chance in it)
  **(call)**.

## 8. Temperament, openings and mercy

**Temperament, worked out every moment.** The fixed `clone.bold_pm` gives way
to a boldness the mind works out each frame, from 0 to 1 **(call)**:
- up with its advantage as it sees it: its muscle and frame against yours, its
  reach against yours, its armour against yours;
- down with its pain against its grit, with how hurt it is (`Feet.hurt`), and
  with its wind;
- up for a moment when you give an opening (below).

Reckless, patient and cowardly come out of that: a big armoured orc in no
pain presses, an even match circles, an outmatched or bleeding one backs off.
The flee, cower and plead modes already in `feet.js` and `cower.js` take
their thresholds from it. `clone.bold_pm` stays as an override for the
sandbox (0 = computed).

**Openings (question 5).** The mind reads three more things the way it reads
a swing: you wrapping a wound, you staggering, and you blinded in an eye or
both. While one lasts its boldness rises and it closes and strikes. It sees
them only if its senses see you, as for everything else.

**Mercy (question 4).**
- **The yield (call):** when the opponent is pleading (today's plead mode)
  and no blow of yours lands on it for `ladder.spare_ms` (5 s), it yields:
  it drops what it holds, rises if it can (or crawls), and makes for its
  gate, which rises for it and lowers behind it. It counts as a win, with the
  same points. A blow on it before it is through the gate is a blow, and if
  it dies it is a kill, not a spare.
- **Mending:** in its half it sits, wraps its wounds, and regrows with scars
  at your next bell, as you did after your last win. You can watch it
  through the bars.
- **The return (call):** a spared opponent comes back as the opponent of a
  later rung: after 1 to 3 more rungs, by chance. It is the same body with
  its scars and lost parts, raised to that rung's figures and kit, and its
  arrival note says so ("the orc you spared returns"). While it waits it
  stays in the north half. At most 3 wait there (`ladder.waiting_max`), and
  the longest waiting comes back first.
- **What it remembers (call):** nothing beyond its body, for now. A grudge
  is in the side list.

## 9. Lasting marks, the report and best runs

- **Scars and wounds:** as now. Flesh regrows as scar after each win, and
  severed parts stay lost for the run **(call: an endless ladder with lost
  limbs is harsh, and that is the point)**.
- **Worn damage:** armour's dents and tears and a weapon's nicks, chips and
  breaks already stay with the item. Kept as is.
- **Blood on weapons:** the blade's paint is browser-only today and gone on a
  reload. It becomes stored with the item, so blood stays on a weapon from
  bout to bout and through a reload. The whetstone does not clean it
  **(call)**.
- **The run's report:** on death, the after-fight report gains a header: the
  rung reached, kills, spares, points earned and spent, and your figures at
  the start and the end.
- **Best runs:** the page keeps your ten best runs (rung, kills, spares,
  date) in the browser, since an arena's store is deleted after a day idle.
  They are shown under the chooser.

## 10. What else changes

- **P** still stops the opponent fighting (the punching-bag case). The ` panel
  gains ladder rows: the rung (settable, to jump to rung 8), the ramp, the
  points per win, the spare time.
- **The duel simulator** keeps the old room, which is the ring's square, so
  its numbers stay comparable. It gains the computed boldness and the
  openings.
- **Save format:** the rung, banked points, the waiting spared bodies, and
  blade paint are stored, so the format goes up and an older arena is moved
  aside, as each format change does.

## 11. The other two places (later, their own designs)

- **The long ring, for firearms:** the same loop and layout, the square
  stretched to about 24 m by 60 m with cover and thin breakable walls and
  glass, guns and bows on its racks, both bodies in modern gear (urban camo
  fatigues, knee pads, steel-toe boots, a plate carrier, MOLLE webbing, a
  modern helmet; backlog side list). It shares this design's ladder, points
  and terminal.
- **The practice ground:** no enemy, hazards kept, for movement (walking,
  running, jumping, falls, climbing, crawling, rolling), the first weather
  tests, and maybe NPCs (backlog side list).
- **Picking:** the chooser gains a place choice when the second of these
  exists. Until then the ring is the only place offered, with the field
  in the ` panel.

## 12. Slices, each playable

1. **The ring.** The place plan (square, ring, halves, gates, marks, racks,
   stands, whetstone, anvil in each half); it becomes the default and the
   field moves to the ` panel; the chooser starts you slight, man or woman.
   The respawn works as today, so it plays at once.
2. **The ladder.** The bout's states on the server, the gates and the bell,
   the reprieve, the rung and its ramp (figures by points, skill, kit,
   armour, kind), no bows or guns in the ring, the rung on screen.
3. **The terminal.** Points per win, the bank, the panel, the re-form, the
   opponent's spending rule.
4. **Temperament and openings.** Computed boldness, and reading your
   wrapping, stagger and blindness. Checked in the duel simulator, then
   played.
5. **Mercy.** The yield, the walk out, mending in the north half, the return.
6. **Lasting marks and the report.** Blood stored on items, the run's
   report header, best runs under the chooser.

## 13. Open questions

1. Should the player be able to yield too (1:1)? A pleading player has no
   input that means "plead". Left out for now.
2. Corpses pile up in the square over a long run (persistence keeps them
   all). They become cover and clutter. That is in the spirit of the place,
   but if it gets in the way, a cart in each half to drag them out would be
   a later slice.
3. Should the opponent also take a reprieve (go to its half's racks before
   walking in), or arrive already kitted? This design says it arrives kitted
   (its kit chosen at the bell) and never uses its half's racks. Today it
   goes to the racks mid-fight; in the ring, with the gates down, its rack
   and stand trips are off and it re-arms from what lies in the square
   (the floor, corpses), as it already can.

## 14. What was built

**Slice 1, the ring (2026-12-08).** `game/models/ring.txt`, a plan in the
field's format: the square (inner faces at ±12 m, walls 1 m thick, 4 m
high), the ring (outer walls' inner faces at ±19 m, a 6 m corridor), the
two half walls across it at the middle of the east and west, and a 4 m
opening in the middle of the square's south and north walls. Anchors: the
marks at z ∓5 m, the rack on the outer south wall (the opponent's mirrored
on the north), the stand on the outer west wall at z −9.5 m (the
opponent's mirrored: the outer east wall at +9.5 m), so the racks, the
mannequins, the anvil (7.5 m east along your rack), the packs and the
loose arrows all land in the halves by the rules they already had.

- The server builds the ring unless started with `DUEL_PLACE=field` (the
  ruin, on ice; `place::choose`, read once in `main.rs`). The ring's
  stores live under `{data}/arenas-ring`, the field's under
  `{data}/arenas` as before, so a store never meets the other plan and no
  format change was needed. The tests, the duel simulator and every pin
  still build the field (`place::choose` is never called there).
- In the ring the chooser offers only the slight body, a man and a woman
  (`wire::lineup_builds`); the suit step after it stays, for testing.
- Differs from the design: the gates are open doorways (the portcullis
  comes with the loop, slice 2); the field is chosen at server start, not
  from the ` panel (a place per arena would mean every `place::get` caller
  taking the arena: a later change if wanted).
- Left for slice 2, as the design has it: the opponent is still rolled as
  today (not yet slight at rung 1); it still walks out through its gate to
  its rack to regear; bows and guns are still on the racks.

**Slice 2, the ladder (2026-12-08).** `game/src/ladder.rs`, the ring's
plan's gates and bell, and the page's `ladderStep` in `main.js`.

- **The gates:** an iron portcullis in a timber frame on the square's side
  of each opening (`gate-s`, `gate-n`, `mech` slides, built raised and
  down 3 m at the start), driven at 1.5 m/s by `mech::drive`.
- **Between bouts:** once the opponent has lain dead `spawn.delay_ms`, the
  page sends `open`: your gate rises and your body re-forms and regrows
  with its scars at once (`growth::reform`, `blood::stub_heal`). E at the
  bell (a post inside the square, east of your gate; the plan's
  `use bell bell gate-s`, `Action::Bell`) lowers your gate, only between
  bouts and from inside the square. The page waits 3 s, then sends
  `spawn` at the `opponent-half` anchor (z +16 m); the server refuses a
  spawn in the ring until your gate has been lowered since the death
  (`ladder::ready`), makes the rung's opponent, and raises its gate. When
  the page sees it inside the square it sends `shut` and its gate lowers.
  `R` puts both gates down again (the mechanisms' rows cleared).
- **The ramp** (`ladder::opponent`): the rung is the fallen plus one. Its
  kind from humans only (rungs 1 to 3), orcs from 4, every kind from 6, at
  the `spawn.<kind>` weights (`spawn.pin` still wins); a woman by
  `spawn.female_pm`; the slight body plus 3 points a past win, each 4 % of
  a slight figure on muscle, endurance or speed by its kind's lean (orc and
  automaton muscle, skeleton and undead speed, humans even), held to what
  its kind holds; a suit of one more kind of piece a rung from none at rung
  1 (cloth to 3, mail from 4, light plate from 6, heavy plate from 8, each
  kind at that or one below). Its loadout is drawn as before (melee and
  shields; the great weapons its push unlocks).
- **On the page:** in the ring the opponent's skill is 2 at rung 1 and
  climbs one a rung to 10 (`clone.skill` is used off the ring); it makes no
  rack or stand trips (its gear sees only what lies on the floor); the
  rung shows top left ("rung 2"; between bouts "rung 1 won: rest, then
  ring the bell by your gate"). The ` panel's blood aid gains "opponent
  bleeds out (ends the bout)" (`bleed-to 0 2`), to test the loop.
- Checked in a headless browser on the ring: the bout ended by the aid,
  your gate rose, the bell lowered it, the rung 2 opponent stood in its
  half, its gate rose, it walked in, its gate shut behind it, rung 2 and
  skill 3 shown.
- Left: bows and guns are still on the racks (the player may take them;
  the opponent no longer goes for them); the rung counts corpses, so a
  spared opponent (slice 5) will need its own count; the opponent's
  points are spent but the player's terminal is slice 3.

**Slice 3, the terminal (2026-12-08).**

- **The bank:** each win banks 3 points (`ladder.bank`), once per win
  (`ladder.paid`, the rung last paid), when your gate opens (`open`). `R`
  empties it (`ladder::clear` in `bodies::reset`). `points` asks for it
  (replied `points\n<n>`); the rung readout shows it between bouts.
- **The terminal:** an anvil-shaped stone (`terminal`, `terminal-top`)
  against the outer east wall in your half (z −9.5 m), the plan's
  `use terminal terminal gate-s` (`Action::Terminal`). E at it opens the
  page's panel (`client/terminal.js`): the bank, muscle, endurance and
  speed with − and +, Done and Cancel (keys: ↑↓, ←→ or 1–3, Enter, Esc).
  Done sends `spend <m> <e> <s>` after a stance line; the server checks
  you are within 2.5 m of the terminal's anchor and the bank holds them.
- **Spending** (`growth::raise_base`): each point adds 4 % of the slight
  body's figure to your base (outside use's caps; growth by use goes on
  over it), the figures are written at once, held to their range, and the
  body re-forms. Checked in a browser: 2 on muscle and 1 on speed took a
  slight body from muscle 600 to 648 and speed 1120 to 1164.
- Left: the weight readout is the weight at spawn, so it does not change
  at the terminal; the panel shows figures, not what a point will make
  them.

**Slice 4, temperament and openings (2026-12-08).**

- **Openings:** the player's look (`playerLook` in main.js) now carries
  `healing` (wrapping a wound, strapping armour, pulling an arrow),
  `staggered` (retching, or rising off the ground) and `blinded` (both
  eyes shut with blood, half or more). `Blade.seen` reads them and
  `Blade.weakness` counts each as a weakening, so the feet's
  `WEAK_BOLD` per weakening makes the clone press in, as it already did
  for a bare, opened, turned or busy player.
- **Temper:** in the ring the clone's boldness is worked out each frame by
  `Feet.temper` over `clone.bold_pm`: up to ±0.3 for its size (frame and
  muscle) against yours, ±0.15 for the reach each holds, ±0.15 for armour
  pieces worn; down up to 0.5 for its hurt (`Feet.hurt`) and 0.25 for its
  wind spent. Off the ring `clone.bold_pm` is used as told. Checked in a
  browser: an armed rung 1 opponent against a bare-handed player sits at
  0.63. `window.duelLadder().bold` shows it.
- Left: the clone's own temperament does not differ between opponents
  (every one starts from the same `clone.bold_pm`); grit does not offset
  pain yet beyond what `Feet.hurt` reads.

**Slice 5, mercy (2026-12-08).**

- **The yield:** the page watches a standing opponent: in plead mode with
  no new wound on it for 5 s (`SPARE_MS`), it sends `yield`. The server
  (`ladder::yield_now`) writes `ladder.yield` and raises the opponent's
  gate. The opponent puts down what it holds and walks out (to the middle
  of the gate's line, then to its half), striking at nothing. `shut` is
  refused while it yields. Hitting it resets nothing on the server: a kill
  before it is through is a kill.
- **Spared:** once it is 1.5 m past the square's north face the page sends
  a stance line and `spared` (`ladder::spared`): `ladder.spared` is
  written, its gate lowers, and the bout is over. `ladder::ended_at`
  (death or spare) now drives `open`, the bell and the spawn, so the
  reprieve, the points and the bell run as after a kill. The readout says
  "rung N won (spared)".
- **Waiting:** at the next spawn the spared body is laid as a body piece
  where it stands (as a corpse is, in its last pose), and
  `ladder.wait.<piece>` holds the rung it comes back on: 1 to 3 rungs on.
  With more than 3 waiting, the longest waiting comes back next.
- **The return:** `ladder::returner` picks the longest-waiting one that is
  due. The spawn makes that rung's opponent of its kind and form
  (`opponent_as`), then `ladder::bring_back` / `respawn::take_body` puts
  the piece's cells, paint and wounds on the new body, sets its formed
  shape to the piece's figures and re-forms it to the rung's figures
  (`growth::reform`: what can grow back grows, as scar), and removes the
  piece. The page shows "the opponent you spared returns".
- **The rung** is now the pieces plus `ladder.returned` plus one, and the
  server tells the page (`ladder\n<bank> <state> <rung> <note>`, sent for
  `points`, `yield`, `spared` and each ring spawn). A spawn after a spare
  has no death row to clear, so the page makes the new clone when that
  reply comes back.
- Test aid: the ` panel's "opponent yields (spare it)" sends `yield`.
- Checked in a headless browser: spared at rung 1 (it walked out, its gate
  shut, 3 points banked), the bell, rung 2 killed, and at rung 3 the
  spared one came back ("returns").
- Left: a waiting body stands frozen in the pose it had (it does not sit
  or wrap its wounds where you can see it); while it walks out it may
  stop to pick a weapon back up; the yield needs the plead mode, which
  needs it badly hurt and you standing over it calmly; `R` clears the
  waiting rows, and its pieces go with every other piece.

**Slice 6, lasting marks and the run report (2026-12-08).**

- **Blood on your weapons** is kept in the browser, not on the server (a
  change from the call in section 9: the server keeps no per-item paint
  today, and adding it means a store format change). Every weapon's stains
  (`Paint.weaponStains`) are saved every 3 s while they change, under
  `clash.blood.<arena>` in localStorage, and put back as an item's kept
  stains before it is first taken in hand (`Paint.keepWeapon`), so blood
  stays on a weapon from bout to bout and through a reload in the same
  browser. `R` forgets them. Another browser on the same arena does not
  see them.
- **The run's words:** dead in the ring, the death screen shows two lines
  over its title: the rung reached, killed, spared, points earned (3 a win)
  and spent, and your muscle, endurance and speed at the run's start and
  now. The run's start figures are kept per arena (`clash.run.<arena>`),
  taken once the first body of the run is known; `R` forgets them. The
  server's `ladder` reply gains the run's kills and spares
  (`ladder::tally`).
- **Best runs:** your death in the ring keeps the run (rung, killed,
  spared, date) among the ten best in this browser (`clash.best`), shown
  under the body chooser in the ring.
- Checked in a headless browser: after a kill and a death the screen read
  "rung 1 reached · 1 killed · 0 spared · 3 points earned, 0 spent", and the
  chooser after `R` listed the run.
- Left: the after-fight report itself is unchanged (the run's lines are on
  the death screen, over it); blood on the opponent's weapons is not kept.
