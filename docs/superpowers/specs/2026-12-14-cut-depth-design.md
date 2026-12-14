# Deeper cuts

Written 2026-12-14. Approved by the owner 2026-12-14 ("I approve").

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

## 3. The owner's answers

- A fully charged light cut that meets bone: "Flesh cut, bone holds". The
  edge goes on through the flesh around the bone; the bone stays, and the
  limb hangs on it.
- Heavies: "Log first". Each blow is logged, the owner plays heavies, and
  heavies change only once the log shows what stops them.
- An uncharged light cut against cloth: "Yes, through cloth".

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

## 7. Slices

1. The blow log (section 6). Deployed; the owner plays heavies; the lines
   are read.
2. The edge goes around bone (section 4), with `Hits`.
3. Light cuts through cloth (section 5), with `Hits`.
4. Heavies: decided from what slice 1 shows.

## 8. Not in this design

- A katana cutting better than a dagger (a keener edge, a longer draw): the
  owner's earlier call was that weapons of one material are equally keen.
- Mail and plate.
- The angled edge's extra cost (`strike.bind`): left as it is, since the
  edge going around bone takes most of its sting (guess).

## 9. As built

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
