# Stage 3D-3: shields, before and after

For the owner. Nothing here is approved yet.

## Decision taken: add a buckler

Your words, 2026-11-16: "Add a buckler" (option 3 below). It is built on `stage-3d` (format 42), not merged. You have not approved this table.

**The buckler:** 0.32 m across, a 5 mm wooden board, 272 g, held at its middle; parry window 400 ms; the rack's ninth place (rightmost); `N` gives the clone a fifth loadout, sword + buckler. Each weapon on it, at the three rolls (weak, middle, strong):

| Blow | Weak | Middle | Strong |
|---|---|---|---|
| Sword light | stopped, held 119 ms | stopped, held 141 ms | stopped, held 162 ms |
| Sword heavy | both stop, held 499 ms | through, keeping 28.8 % | through, keeping 38.1 % |
| Mace heavy | through, keeping 67.9 % | through, keeping 72.7 % | through, keeping 76.3 % (its swing then reaches no flesh: nothing cut) |
| Charged spear | through, keeping 82.7 %, wounds | through, keeping 85.3 %, wounds | through, keeping 87.2 %, wounds |

So B, E and F now hold on the buckler at every roll (F with 19 ms to spare). The round shield and the kite stop all four at every roll, as before; their tests now say so. Pressed 300 ms before the meeting, the buckler parries and a sword guard does not. A sword heavy on the buckler at the weak roll is held 499 ms, the longest a bite may be.

**The round shield's parry window is now 240 ms**, as a sword's. The controller steered the 400 ms window onto the buckler; you can overrule it (the round shield's parry tests would go back to what they first said, at the cost of a new stored format).

- Ruling B1: the buckler has its own shove and rim-blow motions; no limit was loosened.
- Ruling B2: the board is 5 mm, not 6, for margin on F (at 6 mm, 326 g: light held 100 / 117 / 135 ms, no margin at the weak roll). The cost: a slightly weaker buckler.

Not shown: nothing on screen says the buckler's window is wider; it covers much less (low guard ends at 0.717 m, the round shield's at 0.579 m); in scripted play its rim blow never reached the clone.

**What to try:** `E` + quick click at the rightmost rack place takes it; `F` raises it (a fresh press parries); `X` + click is heavy (with a shield: shove, rim blow); `N` twice gives the clone sword + buckler, `B` makes it guard, `K` / `L` make it swing; `C` crouch, `V` view.

## Offered on 2026-11-16 (a record of what was offered; you chose option 3)

The shields are built. Both stop every realistic blow that was recorded. But with tuning limited to the three new settings, three of the design's examples do not hold:

- **B. The kite stops what the round shield does not.** It does not show: both shields stop every recorded blow, the mace heavy included.
- **E. A point punches through wood.** It does not: the fully charged spear thrust is stopped by the round shield at every roll.
- **F. An edge sticks in wood for a moment (the design's test asks at least 100 ms).** It does not: a sword light is held 10 to 14 ms, a sword heavy 52 to 71 ms.

Each is a new test, set aside (ignored) with its reason. Their cause is one figure: the round shield weighs 2.89 kg, so it brings far more than any recorded blow. No setting of the three new knobs can change that (shown below, and searched).

One more thing moved since Task 10: the controller ruled (S12) that a bite must stay under half a second, as the brief asked. The bite setting went from 1000 ms to 499.999 ms. That halved every bite. Before it, the sword heavy passed F: held 105 to 142 ms on the round shield alone, 119 to 162 ms on the round shield of the pair (the clone holding both). Now it fails too.

**The options as offered (decided: option 3).**

1. **Accept the shields as built.** They stop every realistic blow; the round shield is a heavy board, not a buckler. B, E and F stay failing: their three tests are removed, or rewritten to say what does happen (both shields stop everything; a point is stopped by wood; an edge is held 10 to 81 ms). Cost: the material difference between wood and iron barely shows in play, only as the short bite.
2. **Thin the round shield's board** (a seeded part figure; the 0.6 m disc looks the same). Measured on a test-only copy, nothing committed:
   - 3 mm (about 578 g, lighter than the 1.17 kg sword): E holds (the spear goes through and wounds at every roll). B holds at two rolls of three (it fails at the weak roll by 0.5 %). F holds for the sword heavy (264 to 357 ms) but not for the light (53 to 71 ms). A sword heavy pushes the bearer about five times as far (107 to 145 mm against 21 to 29).
   - 2 mm (about 385 g): B and E hold. F still fails for the light at two rolls (79 and 93 ms; 108 at the strong roll). "A shield stops more than a weapon held across" (C) then fails at the weak roll. The heavy's bite reaches 499 ms, the limit.
   - So thinning alone does not give F for the light while the bite stays under half a second.
3. **Add a third shield: a small, light buckler.** Leave the round shield heavy. You asked earlier for "bucklers" with a parry window of about 400 ms. Today that 400 ms window sits on the round shield (0.6 m, 2.89 kg), because no buckler exists. A buckler of about 0.4 kg would likely behave much as the 2 mm board above (385 g, the nearest thing measured): B and E hold, a sword heavy bites deep, a light still bites under 100 ms at most rolls. Its smaller face would also cover less; that is not measured. Cost: a new row, its outline, its rack place, its swings and its poses, both sides; the round shield and its tests stay as they are, and B, E and F would be restated against the buckler.
4. **A shield-only factor** (a new setting) that scales what a raised shield brings. It could give B and E without changing any weight. Cost: one more knob and a rule that is not from the materials; the weights would no longer say what a shield does, which 3D-2 set as the rule.

## How the numbers were made

- **Before:** the code at 9f7ade9, the start of this stage. Every recorded case's reply then is in `game/tests/fixtures/replies-before-3d3.json` (4587 cases), recorded by Task 2. Unchanged today: its sha256 is still `77ff222c…065adc`.
- **After:** the code at 1a97d3b (Task 10, plus the fix round of its code pass). I ran `cargo test -p duel` there: lib 786 passed, 34 ignored; `tests/server.rs` 75 passed. The client suite: 1130 pass. `swing-keys.mjs check`: all keyed swings pass.
- **The shield figures** come from my run at 1a97d3b of the measuring test `measure_shield_examples`, over the 24 recorded shield lines (`game/client/test/fixtures/shield-lines.json`), each replayed at three rolls (850, 1000, 1150: weak, middle, strong). The guards are fully risen.
- **The knob search** is my run of `measure_shield_knob_search` at 1a97d3b.
- **The thin boards** (option 2) are my run in a scratch copy of 1a97d3b, with only the round shield's board part changed; nothing committed.
- Figures of poses (heights, angles, clearances) come from the client builders' tests in Tasks 8 and 9, and are named where used.
- "Kept 60 %" means the blow goes on with 60 % of what it had. "Bite" is how long the sword is held in the wood: the attacker's recovery is that much longer.

## Keys, to try a row

Left click / right click: left hand / right hand. `X` held: heavy. With a shield, the light is a shove and the heavy a rim blow. `E` + click: take or put down with that hand. `F`: raise every held shield (a fresh press parries). `C`: crouch. `V`: view. For the clone: `N` steps through four loadouts (sword + kite, sword + dagger, sword alone, sword + round shield), `B` guards, `K` / `L` swing, `P` passive or fighting.

## The table

Verdicts: **same**, **changed** (with why), **new**, **new, does not hold**.

| # | What happens in play | Before (9f7ade9) | After (1a97d3b) | Verdict |
|---|---|---|---|---|
| | **What did not move** | | | |
| 1 | Any earlier example whose outcome changed | – | none. No earlier test was set aside as "outcome changed" in any task | same |
| 2 | Every recorded blow of every earlier stage (4587 cases: strikes, clashes, guards, gloves, parries, wind, pairs, weights) | recorded | every one replies exactly as before. The 3D-2 before-table is byte-identical too (sha256 `1717bada…95752`) | same |
| | **Rules that change how a body with two items behaves** (no recorded line shows them) | | | |
| 3 | A swing of one hand while the other hand guards | the guard went down with any swing | the guard stays up; only a swing of the guarding item lowers it | changed: so you can strike from behind a raised shield |
| 4 | A swing that is stopped, while the other hand guards | the stop took the whole body's guard down | the stop takes down only that hand's item; the shield still guards | changed: the stop is now per hand |
| 5 | A shield held beside a heavier weapon | the heavier item always guarded | every held shield guards, whatever it weighs; with no shield, the heavier item guards as before. No seeded weapon is heavier than either shield (the heaviest, the morning star, is 1.62 kg), so today this shows only in tests with a lighter test shield; it would matter for a buckler | changed: a shield is what you guard with |
| 6 | A bare-handed body strikes | its guard goes down | its guard still goes down | same (the builder chose to keep it) |
| | **The new examples** (24 recorded lines, three rolls each) | | | |
| 7 | A. Sword light and heavy on a raised shield, at the chest | – | stopped at every roll on both shields; pushed 2 to 29 mm | new |
| 8 | B. The kite stops what the round shield does not (sword light, sword heavy, mace heavy on each) | – | every blow stopped on both shields. The nearest is the mace heavy: it brings 554 262 to 749 885 against the round shield's 2 089 065, about a quarter to a third of it (0.27 at the weak roll, 0.36 at the strong) | new, does not hold |
| 9 | C. A shield stops more than a weapon held across (sword heavy) | sword guard: stopped at the weak roll, both stop otherwise | round shield: stopped at every roll | new |
| 10 | D. A sword light at the thigh, under the round shield raised high | – | lands; cuts 9 to 12, a wound at the middle and strong rolls; exactly as against the clone with no shield | new |
| 11 | D, the contrast. The same blow from the same place, aimed at 1.6 m | – | meets the high shield and is stopped, nothing cut, at every roll | new |
| 12 | D. A spear thrust just outside the raised kite's edge | – | lands in the upper right arm; cuts 12 and wounds at every roll | new |
| 13 | E. A fully charged spear thrust at the middle of each raised shield | – | stopped by both, at every roll; pushed 75 to 102 mm (round), 39 to 52 (kite) | new, does not hold |
| 14 | F. A sword stopped by the round shield is held in the wood at least 100 ms; never by the kite | – | light held 10 to 14 ms, heavy 52 to 71 ms; the kite never holds | new, does not hold |
| 15 | G. Your sword light from behind your own raised kite | – | lands (cuts 6 to 9, wounds); your kite stays up through it; the sword's path never meets your own plate | new |
| 16 | H. A sword light at the clone's flank, its round shield hanging | – | from the shield side it meets the hanging shield first and goes on keeping 61 to 71 %, cutting 5 to 6; from the sword side it cuts 8 to 11 | new |
| 17 | I. The clone's sword light on your raised round shield, `F` pressed 300 ms before | – | parried: the clone is left open 1.46 s, and held in the wood 13 to 18 ms more. The same on your raised sword (240 ms window) is not parried | new |
| 18 | J. Your shove on the clone's raised sword guard, against your sword light on it | – | the shove loads the guard 235 to 319, the light 67 to 91; pushes 59 to 80 mm against 17 to 23 | new |
| 19 | K. The clone holds both shields raised; a sword heavy on each, 2 s apart | – | both guarded, on one shared load: 285 728 to 457 162 after both, against 253 709 to 343 254 for the kite's blow alone | new |
| 20 | The shove and the rim blow on bare flesh | – | they cut and wound nothing, at any roll. The shove lands on the chest; the rim blow, aimed at the chest, lands on the clone's right forearm: one place is recorded for each rim scene (the round's and the kite's), and both land there. Task 10's builder reports it met the arm "from any place tried" (`task-10-report.md`) | new |
| | **The three new settings** | | | |
| 21 | How long a sword can be held in wood (`shield.bite_ms`) | – | started 300 ms, Task 10 set 1000 ms, now 499.999 ms (ruling S12: the longest possible bite is this figure, so this is the largest that keeps every bite under half a second; the longest, 499 ms, is reached at the speed cap) | new |
| 22 | What a point that beats wood keeps (`shield.pierce_pm`) | – | started and stays at half of what it lost. No recorded point beats wood, so it never acts | new |
| 23 | The weight past which a guard rises slower (`guard.raise_g`) | – | started 3000 g, now 2900 g: the round shield rises as fast as a sword guard, the kite about twice as slowly | new |
| | **The shields themselves** | | | |
| 24 | Weight | – | round 2.89 kg; kite 5.59 kg (the sword is 1.17) | new |
| 25 | Time to raise the guard fully | 120 ms for every item | sword and round shield 120 ms; kite 231 ms | changed: heavier rises slower |
| 26 | Walking with the guard raised | 2.8 m/s with any guard | the same with the round shield; 2.25 m/s with the kite (80 %) | changed: the kite slows you |
| 27 | Parry window | 240 ms for every item | the round shield 400 ms (a property of the item); everything else 240 ms | changed: as you asked for bucklers |
| 28 | Standing low guard: how low the shield reaches | – | its low end is at 0.579 m (round) and 0.575 m (kite). The knee, shin and foot are open. Crouching covers lower (at a 0.3 m crouch: round 0.527 m, kite 0.294 m) | new |
| 29 | The round shield's face on the way up to the high guard | – | within 14° of forward everywhere but one sliver (levels 0.62 to 0.635), where it turns up to 25.7° | new |
| 30 | Two shields raised at once | – | each stays on its own side. The pair's high guard tops at about 1.69 m, against 1.755 m for one. One shared guard rises: on the server at the speed of the shield that is met; in the browser it is drawn at the heavier one's speed | new |
| 31 | Walking with a raised shield | – | it clears the thigh by 8 mm (kite) to 11 mm (round) | new |
| 32 | Losing your grasp (a heavy blow) while holding a shield | – | the shield drops too, with everything else held | new |
| 33 | A parry on the wooden face | – | the parry's opening, and the bite on top of it (row 17) | new |
| 34 | A sword thrust on the wooden face | – | it bites like a cut: the sword's blade counts as an edge, not a point (only the spear and dagger points count as points) | new |

Of 34 rows: 3 same, 6 changed, 22 new, 3 new but do not hold.

## Decisions already taken, open to you

**The controller's rulings:**
- S3: a body that loses its grasp drops its shield too (row 32).
- S4: the shield's board sits 80 mm from the palm (50 mm of hand, 30 mm gap), so it never passes through the arm.
- S5: the shield's face direction was flipped from the plan. With the plan's direction the shield faced its bearer.
- S6: a shield outline drawn the wrong way round is no shield, just an item.
- S7: the standing low guard reaches 0.58 m, not the 0.55 m planned; no arm pose inside the joints' limits goes lower without a lean (row 28).
- S8: shield outlines must be symmetric, since the shield is mirrored between hands.
- S9: the round shield's face may turn up to 26° in one sliver of the rise (row 29). Otherwise the high guard would top at 1.70 m.
- S10: a clash with no bite prints exactly as before, so the earlier recordings still match.
- S11: the rise-time pins moved with the new `guard.raise_g`; they are that setting's own figures, not a blow's outcome.
- S12: the bite stays under half a second (row 21). This is why F now fails for the heavy too.
- S1, S2: how the before-recording and the test helpers were arranged; no blow is affected.

**The planner's choices, not yet ruled on by you:**
- The round shield (0.6 m, 2.89 kg) stands in for the buckler and carries the 400 ms window (option 3 above).
- Two shields share one guard and one load (row 19).
- A raised shield brings its whole weight; no lever.

**The builders' choices:**
- While walking, a low shield guard is lifted (up to 0.35 levels) so it clears the thigh; crouching lowers it but lifts it just enough to clear the thighs. Standing still, nothing is lifted.
- The kite has one height: it stays in the middle whatever the look.
- The look's side does not move a shield; only its height does.
- With the gloves, or bare hands, any swing lowers the guard, as before (row 6).
- If both hands' swings are stopped at once, the whole body's guard counts as stopped.
- The bite (row 21): the builder of Task 10 chose 1000 ms; the controller's S12 replaced it.
- The scenes' places (how far, which side, what height) were found by trying until each blow met what its name says.

## What is thin or worse

- **B, E and F** (above). The material rule is built and tested on made-up fast blows, but at the recorded speeds it shows only as a short bite.
- **The bite is short.** A sword light is held 10 to 14 ms: less than one frame at 60 a second. Only a near-even blow is held long (up to 499 ms).
- **A point beats the round shield only at about 27 m/s or more** (Task 6's probe), far above a real thrust. The charge does not enter the meeting, only what is cut after it.
- **The kite beats the round shield only near the speed cap** (Task 5's probe).
- **The shove and the rim blow do nothing to flesh** (row 20), and the rim blow could not be made to reach the chest. They only load a guard.
- **Clearances are tight.** Walking: 8 to 11 mm from the thigh. The kite when crouched: about 0.03 to 0.04 m. The shove's face is 22.3° off its travel against a 25° limit.
- **The two sides disagree on one small thing:** with two shields, the browser draws the shared guard rising at the heavier shield's speed (231 ms for the kite); the server counts it risen at the met shield's speed (120 ms for the round). A blow on the round shield in the first 231 ms may be stopped by a guard the browser still shows rising.
- **Not played by anyone with the player's own shield in the browser:** the rim blow, the low and high guards, two shields raised, a shove landing on a guard. The builders checked these by tests only.

Every figure in the shield rows, line by line: `.superpowers/sdd/2026-11-16-stage-3d3-shields/calibration.md`, sections 3 to 5.
