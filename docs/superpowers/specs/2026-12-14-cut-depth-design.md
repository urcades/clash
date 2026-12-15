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

### As built (slice 6)

A swing fits its range. When a swing is let go (a click at once, a held
swing when its button comes up), the page works out where its foe will be
when the blade meets and moves the whole arc along the body's front to
put the blade there. The player's, the clone's and the bots' swings alike:
`stepSwing` in main.js, the one place every fighter's swing is stepped.

- `Bout.fit` (bout.js) says how far: the foe (the fighter's `other`) must
  be within `swing.fit_cone_deg` of the body's front; the swing's own range
  is where a point `swing.fit_at_pm` out along the weapon comes furthest
  forward over its active stage, standing (`Bout.fitReach`, cached); the
  foe's distance is now's less the two bodies' closing speed until then,
  never under `swing.fit_near_mm`. More than `swing.fit_ahead_mm` past the
  swing's reach: no fit (as today). Too near: in by at most
  `swing.fit_back_mm`. Only a blade's cuts (one hand or two, keyed or the
  chop); thrusts are not fitted (a first try fitted them and the lunges
  lost their bite).
- `Attack.fit` keeps it on the swing (`swing.fit`, metres; set once). The
  arc moves with the shoulder: the waist leans in or back (`fitLean`, one
  lean for the whole swing, found at mid-strike, within the waist bend's
  limits wherever the swing's own lean is) and the keyed arm is turned
  back by as much (`unlean`), so the arc is the same arc, moved, its edge
  and timing unchanged (the 1h chop is posed level at the shoulder and
  moves with it anyway). A fit set after a hold eases in over the first
  30% of the active stage. `Attack.path` (what the server is sent) poses
  the same, so the page judges contact as before. No fit: every pose is
  as it was (the pinned fixtures and swing-key pins did not move).
- Tried first and dropped: moving the hand by the arm's own IK. Pulling
  the hand in 0.1 m turned the blade by up to 75° (the wrist runs out of
  range): the edge would have landed flat.
- Knobs (6; count 653 → 659): `swing.fit` 1000 (on), `swing.fit_at_pm`
  500, `swing.fit_ahead_mm` 300, `swing.fit_back_mm` 300,
  `swing.fit_cone_deg` 45, `swing.fit_near_mm` 500. `fit_at_pm` 500 beat
  700 on the study (129,144 voxels against 128,300).
- Test: `game/client/test/fit.test.mjs`.

What it gives (the swing study re-run with the game's own `Bout.fit` at
release, through the server's `apply_winded`, middle height, uncharged;
all 3,500 runs):

- Every run's voxels removed, summed: 114,330 before, 129,144 after (+13%).
- The two-handed heavy cleave: the forearm or hilt meets first in 37% of
  hits before, 16% after; median removed 38 → 62. The 1h heavy chop
  16 → 41; the 2h heavy chop 62 → 69; the 1h heavy sweep 30 → 43.
- But the cases named in section 8a are not fixed. The waist carries the
  shoulder at most about 0.12 m back and 0.16 m in; walking or running
  into the foe ends with the bodies touching (0.55 m apart), and the
  cleave there needs about 0.3 m. Walking in, the cleave now meets with
  the inner blade instead of the forearm but has no path left in the body
  (katana mean 8 → 9, zweihander 0 → 0; running in 0 → 0). The jumping
  chop forward is unchanged (katana 2h 62 → 58, 1h heavy 9 → 9). The sweep
  at reach: strafing a little better (broadsword 18 → 20, run-strafing
  20 → 26), on the diagonal much better (18 → 43). Standing, the fit moves
  where the best distance is; the best single standing hit went down for
  the 1h slash (katana 66 → 53, guess: the server's cut is very sensitive
  to the exact path, the study's numbers move ±30 between neighbouring
  distances).
- What would fix the walking cleave (a question for the owner, not built):
  a step back with the swing (the feet move), or a close-range cleave
  re-keyed (the hands stop high, the blade drops from the wrist).

Checked: the client suite, `cargo test` (tuning, server), the page on
8098 (a duel in the ring, the clone's blows logged, no console errors),
`duel-sim` (it models the server with `Bout.trialPath`, which never fits:
its numbers do not see this slice). The clone's ranges in mind.js are
unchanged (it stands off at 0.85 of its tip's reach, within the fit's
reach, so its swings fit by little). Not checked: the owner's own play
with the real keys; the bots' host (it runs main.js, so the same code).
Scratchpad: `s6/` (before, after, at500: the study's tables).

### As built (slice 7)

New limits for every blade's swing (`MEET` in tools/swing-metrics.mjs;
`meetFigures`, `meetMisses`, `meetText`): standing, aimed level, the sword
in one hand and in two, light and heavy, against a body 0.7, 0.8, ... 1.1 m
ahead (a column 0.15 m round, 0.85-1.6 m up), the swing's first touch must
be the blade (at least 0.03 m out from the guard; not the forearm or the
hilt), a cut's edge must travel within 30° of square there, and a thrust's
blade middle must move at least 0.82 along its axis. `swing-keys.mjs meet`
prints them; `check` runs them; both searches (one hand and two) now pay
for missing them.

Before the re-key, these missed: the one-handed backhand, light and heavy
(edge 34-48° off square); the two-handed stab (along 0.75 light, 0.23
heavy) and lunge (0.79 light, 0.57 heavy); the one-handed sweep, light and
heavy (edge 32° off square at every distance). Everything else passes.

- Re-keyed: the two-handed stab and lunge (`ARM_KEYS_2H.stab`, `.lunge`,
  `WAIST_KEYS_2H.stab`, `.lunge`; `search stab --two`, `search lunge --two`,
  20,000 steps each). Both now pass, light and heavy. No pinned fixture or
  swing-key pin moved (the client suite's pins hold every one-handed pose
  and the broadsword's paths; none pins these two).
- Not re-keyed: the one-handed backhand. A search found keys that pass
  (edge 22-26° off square, blade first at every distance), but they move a
  pinned fixture the approval did not cover: `pair-lines.json` (the
  off-hand scene picks the first configuration whose blow meets the
  dagger; with the new backhand that is a different scene, and the
  server's pair tests replay it). They also move the guard-cover table
  (`Blade.COVER`, blade backhand at -0.5) and one 1 ms step of the light
  backhand (0.031 m, the limit is 0.03). Waiting for the owner's word; the
  keys are in the scratchpad (`s7/backhand-rekey.patch`).
- Not re-keyed (as the brief said): the one-handed sweep. Reported.
- `check` lists both as `MISSES (known)` and passes (`MEET_KNOWN`).

What it gives (the swing study again, fit on): the 2h light stab meets
flat in 0% of hits (32% before), median removed 18 → 20; the 2h light
lunge flat 67% → 33%, median 0 → 8; the 2h heavy lunge 104 → 105. All
runs, summed: 129,144 → 129,362.

Checked: the client suite (the timing test reruns alone), `swing-keys.mjs
check`, the guard and parry tests, duel-sim, the page on 8098 (a knight
in the ring; the page ran, no console errors from that load; no blows
were struck in the short look). Not checked: a two-handed stab or lunge
thrown on the page by hand.

### As built (slice 6b)

The owner's answer to the walking cleave: step back. When a fitted blade
cut is let go too near for the waist alone, the body plants and takes a
short step back during the swing.

- `Bout.fitPlan` (bout.js; `Bout.fit` is now its `shift`) gives { shift,
  step, plant, away }. The waist's real reach back is `Attack.fitRange`
  (attack.js: how far the bend's limits carry the shoulder for this swing,
  about 0.04-0.11 m; the `swing.fit_back_mm` knob is only a cap). If the
  foe will be nearer than that, the body plants: its own approach stops,
  so only the foe's closing counts. Still too near by more than
  `swing.step_min_mm`, it steps back the rest, at most `swing.step_mm`.
  Not in the air. Not when a planted body would fall short of its foe (a
  run-in from afar comes on, as before).
- main.js `stepSwing` → `stepBackFrame`, for the player, the clone and
  the bots (`stepBodyOf`): the plant drops the walker's speed toward the
  foe (the player's `v`, the clone's or bot's Clone `v`) and holds the
  player's forward key (`planting`) and the mind's goal (Clone.step) until
  the blow ends. From `swing.step_delay_ms` after release the step is a
  push on the walker (`Move.shove`, speed √(2 · push.drag · step)), so it
  goes through the normal movement: Move.step for the player,
  Nav.stepBody for the clone and bots, walls and edges and the solid
  bodies all apply. It slows on the feet's grip (on ice it goes further).
- Knobs (4; 659 → 663): `swing.step_mm` 250, `swing.step_min_mm` 30,
  `swing.step_delay_ms` 0, `swing.step_closing_mm_s` 500 (below).
- Test: `fit.test.mjs` (`bout_fit_plan_steps_back_when_the_waist_is_not_enough`).

Study (the same runs; plant and step modelled as the game does them;
middle height, uncharged; mean/best voxels removed per distance):

| | before 6 | after 6, 7 | after 6b |
|---|---|---|---|
| katana 2h heavy cleave, walking in | 8/66 | 9/66 | 46/78 |
| katana 2h heavy cleave, running in | 0/0 | 0/0 | 24/68 |
| katana 2h heavy cleave, standing | 63/77 | 62/83 | 62/83 |
| broadsword 2h heavy cleave, walking in | 13/102 | 7/59 | 47/85 |
| broadsword 2h heavy cleave, running in | 0/0 | 1/1 | 37/80 |
| zweihander heavy cleave, walking in | 0/0 | 0/0 | 46/75 |
| zweihander heavy cleave, running in | 0/0 | 0/0 | 42/122 |
| zweihander heavy cleave, standing | 68/133 | 73/136 | 61/72 |
| jumping chop forward (katana 2h / zweihander) | 62 / 71 | 58 / 69 | 58 / 69 |
| 1h heavy standing (katana / broadsword / falchion) | 49 / 47 / 50 | 43 / 41 / 44 | 43 / 34 / 36 |

All runs summed: 114,330 → 129,362 → 138,527. The 2h heavy cleave's
median 62 → 72, forearm or hilt first 16% → 5%. The 1h heavies walking
and running in are unchanged (they meet the foe in reach already).

Tuned before the merge: the first version also stepped a body standing
close, and lost there (zweihander 136 → 59 at 0.8 m, falchion 69 → 30 at
0.7 m, broadsword 54 → 24 at 0.8 m). Now a body steps only while it comes
in at least `swing.step_closing_mm_s` (500, a fourth knob: 662 → 663);
standing, the waist alone, as slice 6. The study again:

| | after 6, 7 | 6b first | 6b tuned |
|---|---|---|---|
| zweihander cleave standing at 0.8 m | 136 | 59 | 136 |
| falchion heavy slash standing at 0.7 m | 69 | 30 | 69 |
| broadsword heavy slash standing at 0.8 m | 54 | 24 | 54 |
| katana 2h cleave walking / running in | 9 / 0 | 46 / 24 | 46 / 24 |
| broadsword 2h cleave walking / running in | 7 / 1 | 47 / 37 | 47 / 37 |
| zweihander cleave walking / running in | 0 / 0 | 46 / 42 | 46 / 42 |
| all runs summed | 129,362 | 138,527 | 139,457 |

Checked: the client suite (the timing tests failed under a machine load
of 145 and are not this slice's code), `cargo test` (tuning, server),
the page on 8098 (fighter in the ring, the clone came in close, the
player's blow landed and cut; no console errors from that load). The
clone's ranges: its mind stands off at 0.85 of its reach, so it rarely
plants; duel-sim does not see fits or steps. Not checked: the step with
the real keys and a wall at the back; bots in a deathmatch.

### As built (slice 7b)

The one-handed backhand re-keyed (approved by the owner): six new arm rows
and waist twists [32, 1.3, -19.7] in `attack.js`, from a key search with a
pace term (the light swing's fastest tip step between samples held near
0.037 m; `SWING_PACE` in `swing-keys.mjs`). Continuity: worst tip step
0.0272 m per ms (the old keys 0.0268), under the 0.03 limit; meets 13-26°.
The backhand is out of `MEET_KNOWN` (the sweep stays).

Re-recorded pins, each for the new backhand only:

- `game/client/test/fixtures/sword-paths.json`: light|backhand|0,
  light|backhand|0.4, heavy|backhand|0, heavy|backhand|0.4 (the others
  differ by under 5e-11).
- `game/client/test/fixtures/one-handed-poses.json`: the eight backhand
  entries (mace and morning-star, light and heavy, pitch 0 and 0.4).
- `Blade.COVER` in `blade.js`: the backhand rows of every family
  (`guard-cover.mjs`).
- `pair-lines.json`: unchanged, after the fix below.

The page and the server disagreed (a fix, not a pin). The pair recorder,
like `main.js`'s `cutFrame`, tested a held weapon on the straight sweep
between two frames; the server tests the path the strike sends (the arc
from the contact on). The new backhand is fast and curved: between two
frames its chord crossed the left dagger at turn -0.8 while its arc passed
21 mm wide of it, so the page said "met the dagger" and the server met
nothing. Now a weapon met on the chord counts only if the path that would
be sent from that point meets a weapon too (`Bout.weaponOn`, an `arc`
argument to `Bout.firstTouch` and `Bout.lastTouch`, used by `cutFrame`
and `record-pair-lines.mjs`). The other recorders (clash, guard, parry
lines) still test the chord alone; their fixtures did not move. Not
checked: the arc is `Attack.path`'s stroke, without `carryThrough` or the
thrust's `fromSkin` start that `strikeLine` adds.

The heavy backhand stays poor (35% flat, 36% forearm or hilt first,
contact a fifth of the way up the blade). The key tool rates its meets as
the light's (14-26°), so the trouble is in the swing in motion, not the
keys' shape; guess: its longer sweep (a ±1.1 past the keys) and windup
bring the hand in first. Not fixed here.

### As built (slice 2)

The edge goes around bone (section 4), in `resolve_halted` (`strike.rs`):

- An edged blow (keen) that cannot shear a bone voxel leaves it and goes on,
  paying that voxel's cut cost as drag (`strike.bone_drag_pm`, 1000 = the
  full cost, bound by the blade's width as a cut is). The blow log says
  "went around bone N".
- It goes around only while flesh of that body is still ahead on its path;
  with nothing left but bone (a skeleton) it stops on the bone as before.
- The owner's "the bone should hold": an edge stopped on bone it cannot
  shear leaves that bone whole. It no longer crushes it. A point, a blunt
  blow, or an edge stopped on other tissue crushes as before. Before this,
  two uncharged dagger slashes on one place freed the forearm by crushing
  its bone (Q34); now they do not.
- `Hits` (`hits.js`) follows: an edge's predicted layer runs on past bone
  (only flesh counts toward its size), and pays `boneCost` for bone it
  cannot shear; it never stops on bone it reached first.

Measured with the server's `apply()` (roll 1000, default body, the
weapon's own path across the part, "removed" = voxels taken):

| Blow | Target | Before | After |
|---|---|---|---|
| katana light, uncharged | bare forearm, square | 7, stopped at bone | 11, around 1 bone, not stopped |
| katana light, uncharged | bare forearm, 45° | 6, stopped at bone | 8, around 2 |
| katana light, charged | bare upper arm, 45° | 17, crushed 1 bone | 20, around 4, momentum spent |
| katana light, charged | bare forearm, 45° | 16, cut off | 25, cut off |
| katana light, charged | cloth upper arm, 45° | 17 | 19 |
| katana heavy | bare torso, square | 35, crushed 1 bone | 37, around 2 |
| dagger light, uncharged | bare forearm, square | 7, cut off (crushed bone) | 11, not cut off |
| broadsword light, uncharged | bare forearm, square | 7, cut off (crushed bone) | 11, not cut off |
| heavies on the arms | all | unchanged | unchanged |
| uncharged lights on cloth | all | turned | unchanged (slice 3) |

The charged light katana at 45° into a bare upper arm does not yet leave
it hanging: its momentum is spent beside the bone (even with drag 0 it
takes 26). The width bind (`strike.bind`) is the limit; see the bind
change below.

Re-recorded pins (owner's word, 2026-12-14), each checked by switching the
rule off (and, for the second pass, the old crush back on), which gave
every result as recorded before:

- `replies-before-3d3.json`: 941 entries (edges around bone), then 70 of
  them again (bone holds).
- `NO_WEAPON_DIGESTS`: 798 fingerprints changed and 51 sword-light head
  lines left the list (the edge goes around the skull and on to the guard,
  so they now meet a weapon: guard-lines 338/958 → 349/947, also /down;
  parry-lines 464/1264 → 493/1235); then 70 fingerprints again (bone
  holds).
- The no-hand digests: 6 sword-heavy entries.
- The one-item digests: guard, parry and wind (guard and parry again for
  bone holds).
- `SWORD_SCENES`: 80 of 200. `SWORD_STRIKES` did not move.
- Calibration: "stopped at bone" now reads "bone holds" (the bone is not
  cut). The skeleton's light sword cut now takes nothing and frees
  nothing (it stopped on bone and left it whole); it used to crush it.
  Other examples that moved: a charged light forearm stump; a slanted cut
  on the hand frees one piece; a well-timed block's 850 roll at the head;
  the glove guards at the head (the edge now reaches the guard).

### As built (slice 3)

Light cuts get through cloth (section 5), in the worn-armour layer of
`resolve_halted`: an edge short of a soft voxel's gate (cloth, leather,
padding; `ArmourCell::soft`) but with at least `armour.soft_slip_pm` (350)
of it slips through: the voxel is cut, its cut cost paid, and it keeps only
`armour.soft_keep_pm` (400) of what is left. Under that share it is turned,
as before. Cloth's material row is not changed. A charged light or a heavy
(over the gate) is as before; mail and plate are not soft. `Hits.throughSoft`
follows (`softSlip`, `softKeep` from the same knobs).

Measured (roll 1000, default body, cloth suit; "removed" = voxels taken):

| Blow | Target | Before | After |
|---|---|---|---|
| katana light, uncharged | cloth upper arm, square / 45° | 0, turned | 2 / 1 skin |
| katana light, uncharged | cloth forearm, square / 45° | 0, turned | 3 / 2 skin |
| broadsword light, uncharged | cloth arms | 0, turned | 1-3 skin |
| dagger light, uncharged | cloth arms | 0, turned | 1-2 skin (and a bruise) |
| charged lights, heavies | cloth | as before | as before |

The armour layer takes about two thirds of an uncharged light (the katana's
81: 54 spent in the cloth), as the design guessed.

No pinned fixture moved (no recorded case has a cloth-covered target).
One example changed, as the design asks: section 8's "cloth stops a light
cut" now reads "an uncharged light cut gets through cloth, taking less than
on bare flesh".

### As built (slice 5)

Flat judged at contact (section 8c). A clicked swing whose line says its
edge is judged where its blade first meets: the server runs the meeting
once with the whole weapon (grip and forearm too) and takes the first voxel
an edged zone meets, its sample and its place along the blade
(`strike::flat_at`; `flat_on` is now `flat_at` at the first sample in the
middle of the first edged zone, as before). The page's edge, said at the
first sample, is carried to the contact's sample by the least turn of the
blade's axis (guess: a roll about the blade's own axis between samples is
not seen). An edge that meets nothing is not flat. The page's `Hits.flat`
follows, from `Hits.first`'s sample and the met voxel put on the blade.

Measured on the swing study's 3490 paths (the clone standing; paths
recorded before slices 6b and 7b, so the backhands are the old keys):

- Landing flat: 189 before, 30 after. 160 no longer flat, 1 newly flat (a
  zweihänder light stab). Every changed result changed with its flat call;
  nothing else moved.
- Most of the 160 were two-handed stabs and lunges (katana and broadsword,
  132): judged at contact their way runs along the blade, so the point
  leads. Then sweeps (falchion, katana, 15) and backhands (13).
- Still flat: 30, mostly one-handed backhands (25) and a few two-handed
  stabs.
- Voxels taken by the 160: the light ones now cut (for example the
  broadsword's two-handed light stab, 0 → 228 over 25 cases); the
  katana's two-handed heavy lunge takes less (4624 → 3096 over 24): landing
  flat, it had crushed and freed more than its point now cuts.

The cost: a clicked swing with an edge runs the meeting twice (once to
judge, once to carve).

No pinned fixture moved (the recorded lines do not say their edge).

### As built (slice 4)

Strength (section 7), as the owner chose ("Yes" to the square root only
for bodies weaker than normal): a clicked cut's or blunt blow's build
factor is √(muscle ÷ 1000) below the default muscle and the muscle figure
itself (as today) at or above it; the two meet at 1000. Thrusts keep the
figure throughout. `Build::drive_blow_pm(exp_pm)` takes the knob
`build.blow_exp_pm` (500 = √; 1000 = the figure everywhere). The defender's
swing met in a clash takes the same factor. The page's `predictMomentum`
follows (its thrust: the figure).

What else reads the muscle figure: the clone's judgement of a lance
(`Blade.through`, `LANCE_MUSCLE`) is about thrusts and does not move; the
ladder spends points on the figure, not on force; the timing
(`Build::swing_pm`) was already √.

Measured (roll 1000, the slight body, muscle 600; momentum, then voxels
removed):

| Blow | Before | After |
|---|---|---|
| katana light, uncharged | 48; upper arm 4, torso 4 | 62; upper arm 7, torso 6 |
| katana light, charged | 121; upper arm 17 | 156; upper arm 25 |
| katana heavy | 275; torso 28 | 355; torso 31 |
| broadsword light, uncharged | 52; upper arm 5 | 68; upper arm 8 |
| broadsword heavy | 300; torso 30 | 387; torso 32 |
| dagger (its blows are thrusts) | unchanged | unchanged |

Muscle 2000 and above: unchanged (the demigod and "a very strong light cut
cleaves plate" pass as before). No pinned fixture moved (the recorded
cases are default bodies).

### As built (the bind lowered)

`strike.bind` 200 → 45 (the owner: "Yes, lower it", then "Full drop",
2026-12-15). 45 is the highest value at which a fully charged light katana
at 45° into a bare upper arm cuts all its flesh, goes around the bone and
is not stopped (the arm hangs by the bone); at 50 one skin voxel stops it.
`Hits` does not read the bind (its guess leaves it out, the cautious side).

Measured on top of slices 2 to 5 (roll 1000, default body, voxels taken;
before → after):

| Blow | Target | 200 | 45 |
|---|---|---|---|
| katana light, charged | bare upper arm, 45° | 20, momentum spent | 41, around 2 bone, not stopped |
| katana light, uncharged | bare torso, square | 8 | 15 |
| katana heavy | bare torso, square | 37 | 77 (into the lung) |
| broadsword heavy | bare torso, square | 38 | 88 (lung 20, heart 3) |
| dagger heavy | bare upper arm, 45° | 21 | 43, not stopped |
| heavies | bare arms | unchanged voxels | more momentum left |
| katana light, uncharged, slight body (600) | bare torso | 6 | 12 |

Ruling Q24 changed by the owner (2026-12-15, "Let's keep it and accept
slivers"): a heavy slanted across the neck at roll 1150 now goes through,
takes the head off, and frees a small flap of torso and neck (11 voxels)
and a sliver of neck (8).

Chest calibration ruling (the owner, 2026-12-15, "Yes"): a heavy at its
strongest roll (1150) may touch the spinal cord. The square heavy through
the chest's gap row does so at 45. Lower rolls must still stop in the chest
short of the cord, and no roll may come out the back.

Examples that moved with it, each checked by the change alone (the commit
before passes them all): a charged light slanted across the hand goes
through it; the spent guard against heavies opens on blows [3, 4, 3] (was
[3, 3, 4]); the low glove guard's sword light at the head meets the glove
at every roll; the carve's stopping time 775 (the window is now 500-800);
the chest heavy calibration takes up to 127 of 164 torso voxels (the
limit is now four fifths).

Pins re-recorded (the bind alone changed): `replies-before-3d3.json`, 2127
entries; `NO_WEAPON_DIGESTS`, 1625 fingerprints, 59 lines left the list
(guard-lines 360/936 and /down, gloves 6/12 and /down, parry-lines
524/1204); the no-hand digests, 18 sword entries; the one-item guard,
parry and wind; `SWORD_SCENES`, all 200; `SWORD_STRIKES`, all 3.
