# Deeper cuts

Written 2026-12-14. Approved by the owner 2026-12-14 ("I approve").
Extended the same day with strength (section 7) and the swings (section 8),
after the blow log and a swing study; approved by the owner the same day ("I approve").

## 1. What was asked

The owner, for both the single-player arena and the deathmatch: "attacks
don't seem impactful enough for some reason, particularly on unclothed or
lightly-clothed (cloth) enemies. Like, with a fully-charged light attack of
a katana, I should be able to cut an arm nearly off, or at least through to
the bone. a fully-charged strong attack with a katana should easily cut
through limbs." And: "slicing weapons feel a little weak right now on
enemies who are not wearing plate."

## 2. What was found

Measured through the server's own `apply()`, a katana into the middle of a
bare, still, unguarded left arm (upper arm 140 mm thick, forearm 80 mm),
roll 1000:

| Blow | Upper arm | Forearm |
|---|---|---|
| Heavy, even uncharged (459) | cut off | cut off |
| Light, full charge (202), edge square | cut off | cut off |
| Light, full charge, edge at 45° | 60 mm, stops at bone | 60 mm, stops at bone |
| Light, uncharged (81) | stops in muscle (square) or at a nerve | stops at bone |

- **Bone is a gate, not a cost.** An edge needs 115 in hand (bone's
  `shear_y`) to cut each bone voxel; once past, a bone voxel costs only about
  8. The charged light blow at an angle arrives with 99 to 105 and stops.
- **A stop is all or nothing** (strike.rs, the halting rule). When the edge
  fails on one voxel, the whole blade stops: the flesh beside the bone, in
  the other rows of the cut, is not cut either. About half the blow's
  momentum is left unspent.
- **An angled edge pays more.** `strike.bind` (200) raises each voxel's cost
  with how much of the edge is cutting at once; at 45° it takes about 30 % of
  what is spent.
- **Cloth turns every uncharged light cut**: it needs 25 × `armour.edge_pm`
  5.5 = 137.5, and a light click brings 81 to 88. Nothing is cut. A charged
  light or any heavy passes it and pays about 15 (7 %).
- **Mail on the arms** needs 1980: even a fully charged heavy (1147) is
  turned.
- A katana's edge cuts exactly like a dagger's: only the momentum differs.
- **Nothing drifted by accident.** The tissue rows, `cut_cost`, `bind` and
  `charge_gain` are unchanged since 2026-11-12; the weapon lab moved the
  katana's momentum by about −2.4 %.
- **Why heavies feel weak in play is not known.** On a still arm they sever;
  the owner's real blows were not kept (hall arenas are deleted when they
  close; a store keeps only its last 256 strikes). Guesses: a raised weapon
  or a clash cuts the blow short; many hits are a held blade brushing past
  (live contacts), not a clicked heavy; mail on a spawn suit; wind (up to
  −40 %); the edge landing flat.

Found later (the blow log, slice 1, and a swing study):

- **A slight body swings at 60 %.** The ladder starts every run, and every
  opponent and bot, with the slight build: muscle 600. A clicked blow's force
  is × muscle ÷ 1000 (`Build::drive_blow_pm`, stats slice 1d, "a strong arm
  keeps driving the weapon through the cut"). A katana heavy starts near 275,
  not the 459 the still-arm test used.
- **The owner's concern, in their words:** "whether the actual attacks
  themselves are optimized for the most destructive parts of the weapon — we
  designed the attack animations long before we retooled the design of
  weapons ... I have a feeling that sometimes when I swing a sword, it's not
  optimized for the blade to cut through the target depending on when i'm
  performing a slash + directional movement input. Only 'heavy overhead
  swing'-style attacks seem to give me stable damage output."
- **The swing study** (every swing posed with the game's own code against the
  clone's real voxels, the rest through the server's `apply_winded()`: 6
  weapon and grip pairs, light and heavy, 15 movement states, 3 heights, 8
  distances; 3,490 runs):
  - Movement barely moves the arms (at most 5 cm; crouching 30 cm). What it
    changes is the variant (one hand: none or S slash, W thrust, D sweep, A
    backhand, dash lunge, air chop; a two-handed heavy is the cleave on any
    grounded key) and the distance at contact: walking in during a wind-up
    closes about 1 m, so the target is inside the arc.
  - The server gives no credit for where on the blade it meets: the edged
    zone runs the whole blade. Cut is lost only to the forearm or hilt
    meeting first, a flat landing (`flat_on`, over 45°, judged once at the
    blade's middle at the first sample), or little path left in the body.
  - The overhead is steady because it is one swing whatever the keys, its
    edge moves in its own plane (flat angle 14–21°, against 29° for slashes,
    34° sweeps, 39–50° backhands), and a vertical arc passes the body from
    0.7 to 1.1 m.
  - Worst: the two-handed cleave walking or running in (nothing cut, 39–59
    standing: the forearm meets first); the one-handed heavy backhand (1–2,
    30–35 for a slash: the forearm or hilt leads, the edge near flat); the
    two-handed thrusts and lunges (often nothing: they land flat, 81–90°);
    the broadsword's thrust (no point); jumping chops forward (the inner
    blade).
  - Scratchpad: `swingstudy/` (the harness `study.mjs`, `by-variant.md`, the
    matrices).

## 3. The owner's answers

- A fully charged light cut that meets bone: "Flesh cut, bone holds". The
  edge goes on through the flesh around the bone; the bone stays, and the
  limb hangs on it.
- Heavies: "Log first". Each blow is logged, the owner plays heavies, and
  heavies change only once the log shows what stops them.
- An uncharged light cut against cloth: "Yes, through cloth".
- A swing fitting the target's range at release: "Yes, fit to range".
- Re-keying the backhands and the two-handed thrusts (their pinned swing
  keys move): "Yes, re-key them".
- A slight body's blows losing less force than its muscle figure: "Yes,
  soften it".
- Flat judged where the blade meets the body: "Yes, at contact".
- Movement keys choosing the swing: "Keep as today".

## 4. The edge goes around bone

When an edge cannot shear a bone voxel, that voxel stays, and the blade does
not stop there. The edge goes on along its path through every other voxel
it can cut: the flesh beside the bone, and the flesh past it. The blade
stops only where it can cut nothing more (its momentum spent, or nothing
left but voxels it cannot cut).

- Meeting a bone voxel it cannot cut still costs the blow: it pays that
  voxel's cut cost as drag (guess: the full cost, as if cut; a knob,
  `strike.bone_drag_pm`, 1000).
- The same rule for every edged weapon and every body: the player, the
  clone and the bots (one rule). Points (thrusts) and blunt blows are not
  changed.
- A bone voxel the edge *can* cut is cut, as now: a heavy still takes the
  limb.
- What it should give (guess, to be measured): a fully charged light katana
  at any angle leaves a bare arm hanging by its bone; an uncharged light
  goes a little deeper than now; a heavy is unchanged on a still arm.
- The page's predicted cut (instant hits, slice 3) copies the server's rules
  for how deep a cut goes: `Hits` must learn the same rule, or it will hide
  too few voxels (it never hides more than the server takes, so nothing goes
  wrong, but it predicts less).

## 5. Light cuts get through cloth

An uncharged light cut gets through cloth, but most of its force goes into
the cloth, so it opens little more than the skin. Charged lights and heavies
are as now.

- How (guess): cloth's gate for an edge drops below a light click's momentum
  (cloth: 25 × `armour.edge_pm`; for example `armour.edge_pm` 5.5 → 3, so
  75), and the layer's cost rises so an uncharged light leaves with about a
  third of its momentum. Which numbers move, and whether leather and padding
  move with cloth, the builder measures and the design's "As built" says.
- Mail and plate are not changed.
- The page's prediction (`Hits.throughSoft`) copies the same rows.

## 6. The blow log

Each blow writes one line to the server's log: who struck, with what,
light or heavy, the charge reached, the momentum at contact and what
changed it (roll, strength, wind), whether a clash or a guard met it, the
armour layers it met, the voxels removed by tissue, and why it stopped (bone,
armour, momentum spent, a flat landing, a clash). The same line for every
body. Written in the arena and the deathmatch alike, on 8095 and the live
site.

- Behind a knob or an environment switch (guess: on by default for now, it
  is one short line a blow; off later).
- With the log, the owner plays katana heavies; the lines are read and the
  cause is reported. What changes for heavies is then a new question to the
  owner.

## 7. Strength: a slight arm loses less

A clicked blow's force follows the square root of muscle, not muscle itself:
× √(muscle ÷ 1000). A slight body (600) swings at about 77 % instead of 60 %;
a strong one (2000) at about 141 % instead of 200 %; the default (1000) is
unchanged.

- Guess: the square root, as the swing's timing already takes
  (`Build::swing_pm`); a knob `build.blow_exp_pm` (500 = √, 1000 = today's)
  lets it be tuned.
- Thrusts' body share (× √ of the thrust mass) is unchanged.
- One rule for every body. The clone's judgement of its own reach and
  advantage, and the ladder's point values, read the same figure; the
  builder checks they still make sense and says so.

## 8. Swings meet with the edge

### 8a. A swing fits its range

At release, the swing's arc is moved along the aim line (or scaled) so the
blade's outer part, not the forearm or the hilt, passes through the target
at the distance it will really be at contact, given how the body is moving.
With no target, or one out of reach, the swing is as today.

- Fixes the cleave walking or running in, the jumping chop forward, the
  sweep meeting with its point at the end of its reach.
- The page judges contact as now (the same code for the player, the clone
  and the bots); the server is unchanged by this part.
- The clone's ranges (`mind.js`), guards and parries are checked again.

### 8b. Backhands and two-handed thrusts re-keyed

The one-handed heavy and light backhands and the two-handed stabs and
lunges are re-keyed so that, from 0.7 to 1.1 m (not only 1.0 m):

- the blade meets before the forearm or hilt;
- the edge is within 30° of square (the server's flat angle);
- a thrust's blade moves mostly along its length (its middle at least 0.82
  along the axis).

These limits join `swing-metrics.mjs` for every swing. The swing-key pins
move for the re-keyed swings only (approved by the owner); parries and
guards that read those swings are checked again.

### 8c. Flat judged at contact

The server judges an edge flat where and when the blade really meets the
body (the contact's zone and sample), not at the blade's middle at the first
sample. The page's prediction (`Hits`) follows. Fewer good cuts turn blunt;
a truly flat blade is still blunt.

### 8d. What stays

Movement keys choose the swing as today (one hand: slash, thrust, sweep,
backhand, lunge, chop; two hands: the cleave). The broadsword's thrust
stays as it is (it has no point).

## 9. Slices

1. The blow log (section 6). Built and deployed (generation 6).
2. The edge goes around bone (section 4), with `Hits`.
3. Light cuts through cloth (section 5), with `Hits`.
4. Strength: a slight arm loses less (section 7).
5. Flat judged at contact (section 8c), with `Hits`.
6. A swing fits its range (section 8a).
7. Backhands and two-handed thrusts re-keyed (section 8b).
8. Heavies: whatever the log still shows once the slices above are in.

## 10. Not in this design

- A katana cutting better than a dagger (a keener edge, a longer draw): the
  owner's earlier call was that weapons of one material are equally keen.
- Mail and plate.
- The angled edge's extra cost (`strike.bind`): left as it is, since the
  edge going around bone takes most of its sting (guess).
- One heavy per weapon whatever the keys (the owner kept the keys choosing).
- Credit for where on the blade it meets (a sweet spot): the range fitting
  makes the outer blade meet anyway.

## 11. As built

### As built (slice 1)

The blow log. Every committed blow writes one line to the server's
stdout, beside the `dm:` and `bots:` lines: clicked swings, live contacts,
throws, arrows, rounds, flail heads, stomps and landings, by the player,
the clone and the bots, in the arena, the ring and the deathmatch. A
refused blow writes nothing; the line is printed only after the strike's
transaction commits.

- Code: `game/src/blowlog.rs` (new) makes the line; `strike::apply_as`
  gathers what it already worked out (the force's parts, the weapon met,
  the flat landing, the armour by material) and prints it after the commit.
  `strike::Outcome` gained `trace` (`strike::Trace`): where an edge or
  point stopped (tissue, momentum, what it needed, the edge's keenness),
  the floor reached, the momentum in and out of each body's armour, the
  armour voxel that turned the weapon, and the first and last travel step
  in which a body voxel was cut. Nothing reads `trace` to decide anything.
- Knob: `log.blows`, 1000 (on); 0 turns the lines off. Knob count 652 to
  653 (`tuning.rs`, `game/tests/server.rs`).
- Test: `strike::apply_tests::a_blow_writes_its_line` (one line, its
  words; none with the knob at 0; the same blow either way).
- No game result changed: `cargo test --workspace` all green, the pinned
  fixtures untouched.

The line, its parts split by ` | `:

    blow: <attacker> -> <struck> | <weapon> <attack> <variant> [(kind)] [thrust] [charge N%]
        | momentum M (base B, roll xR, speed +S, charge xC, force xF: wind .. pain .. opened .. build .. arrow in arm .. from the ground ..)
        | met <whose> <weapon> (a parry|a guard|a swing|a carried weapon|in its line|wrapped by the chain): blow X vs Y, through with N%|stopped|both stopped
        | landed flat
        | armour: <material> cut/dented/marked N, <body>'s armour took T of M, <material> turned the edge (mm along it) with M in hand
        | cut skin 6, fat 8, ...; crushed ...; bruised N; blade D mm into it
        | stopped: bone gate (had H, needed N[, the edge worn to K keen]) | <tissue> would not cut | armour turned it | armour (skidded) | by the weapon it met | momentum spent | not stopped, left L
        | hit <parts> | CUT OFF <parts> (N voxels)

Names: the deathmatch's seat names (bots marked `(bot)`), else `player`,
`clone`, `piece N`, `body N`. Momenta are whole units. "blade D mm into
it" is the blade's travel while it cut body voxels (whole voxels of
travel), a stand-in for depth. Tissues are listed in the order met. The
force's parts are shown when not 1000; they are the figures that were
multiplied, so their product is near, not exactly, the force (a thrust
takes a share of the wind).

What the first lines showed (guesses, for slice 4): every body chosen on
the new-game screens as "Man" swings with `build x0.60` (frame 850,
muscle 600): its clicked blows start at 0.6 of the weapon's force; a
katana heavy came in at 236 where the design's still arm measured 459. A
clone's broadsword worn on plate showed `the edge worn to ...` (a worn
edge needing far more). Many hits are live contacts (a held blade brushing
past) at 30 to 230, which stop at bone (`had 78, needed 115`). Carried
weapons and shields stop live contacts.

Left: the clicked katana heavies and lights against the clone in the ring
were not all played here (the browser pane was hidden, the page's clock
stops then); the owner's play is the test. The deathmatch writes the lines
(bots and players alike).
