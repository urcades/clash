# Stage 3D-2: how clashes and guards come out, before and after

For the owner. **Approved by the owner on 2026-11-16 ("Approve the table"), with no row changed.** The changed expectations are in the commits marked `retune(unapproved)` (d93f889 and its test follow-up 65e6f85); the mark is what they were called when made, and they now stand. The rest of this document is as the owner read it.

## What changed, and why

Every weapon is now made of parts (blade, grip, guard, pommel, haft, head, shaft), each of a material, and its weight follows from them: the sword 1.17 kg, the dagger 0.31, the spear 1.53, the mace 1.49, the morning star 1.62, a pair of gloves 0.57. When two weapons meet, a swing brings the weight of its weapon that is behind the meeting point times how fast that point is moving there, so a blow met near the hilt brings more than one met at the tip, and a thrust or a punch has the whole weapon and the arm behind it. A struck weapon counts as swinging only while it is in its active stage and not moving along with the blow; a weapon being drawn back, held, or carried brings only a small share of its weight. A guard now holds by its real weight, so a sword guard is a sword's weight and a dagger guard a dagger's. Heavies still bring more than lights in a cut, because of one setting kept from before (see the decisions below), even though every recorded heavy travels a little slower than its light. What happens after a meeting (going through weakened, stopped, both stop, pushed back, knocked open, parried) is the same rule as before; only what each side brings changed.

## How the numbers were made

- **Before:** the before-table recorded from the code as it was at the start of this stage (commit 7aeb0c0), file `game/tests/fixtures/clash-before-3d2.json`. Checked untouched today: it is byte-identical to the commit that recorded it (0e7d72a; `git diff 0e7d72a` on it is empty) and its sha256 is 1717badad3ad28a77545fc67c91444014028743cd5040e54df80fffcd3f95752.
- **After, same recordings:** the same recorder run at commit e343d78 (the calibrated defaults) over the same 4530 cases, the same arenas and the same three rolls, written beside it and compared case by case.
- **After, new recordings with travel:** the spec's own examples are judged on lines recorded again with the struck weapon's travel (`weight-lines.json`), because the old recordings cannot say whether the struck weapon was coming at the blow. These have no "before"; where a row uses them it says "with travel". They come from my run at e343d78 of the measuring tool (`measure_weight_examples`).
- A few rows use a figure that is in neither table; each says where it comes from.
- Ranges are across the three rolls (weak, middle, strong). "Keeps 82%" means the blow goes on with 82% of what it had.

## The examples

Keys: left/right click (or Z/G) are the player's hands, X held makes a heavy, F raises the guard (a fresh press parries), K and L are the clone's swings, B makes the clone guard. No key gives the clone a mace; the mace examples are judged from recorded lines, as in 3B.

| # | What happens in play | Before | After | Verdict |
|---|---|---|---|---|
| 1 | Player's spear thrust, X held and fully charged, into the clone's mace heavy (uncharged or half-charged) | goes through, keeping 25-45% (uncharged mace; the half-charged was never recorded) | with travel: both stop on the weak and middle rolls, goes through keeping 31-32% on the strong roll, for both maces. On the old recording (which now reads the mace as not coming at it): goes through keeping 99% | changed |
| 2 | The same meeting, the clone's mace line reaching the server first | both stop on the weak and middle rolls, the mace goes through keeping 32% on the strong one | with travel: against the uncharged mace the spear stops it on the weak roll and both stop otherwise; against the half-charged one both stop at every roll. The mace never goes through | better matches the design |
| 3 | Player's dagger light stab (left click, dagger) into the mace heavy | stopped | with travel: stopped, at every roll, against an uncharged or half-charged mace | same |
| 4 | Player's dagger heavy stab (X + click) into the mace heavy | goes through, keeping about 36% (pinned by 3B-1's test, not in the before-table) | with travel: stopped at every roll | better matches the design |
| 5 | Player's sword light into a dagger the clone is only drawing back | not distinguishable before: the server took any swing as coming at the blow | with travel: goes through, keeping 96-97%, as through a carried dagger | better matches the design |
| 6 | Player's sword light into a spear the clone is only drawing back | as above | with travel: goes through, keeping 82-87% | better matches the design |
| 7 | Two sword lights meeting (left click against the clone's K) | both stop on the weak and middle rolls; the player goes through keeping 27% on the strong one | with travel: the player's light is stopped at every roll, and on the clone's line the clone's goes through keeping 37-53%: the two blades met at very different places (the player's near its tip, the clone's near its hilt), so they were not equal as recorded. Old recording: goes through keeping 78-84% | worse |
| 8 | Player's sword light through the clone's sword simply carried | goes through, keeping 86-89% | goes through, keeping 82-87% | same |
| 9 | Clone's mace heavy (uncharged) on the player's raised one-handed sword guard (F), at the chest | both stop, pushed back 106-111 mm | stopped, pushed back 110-149 mm | changed |
| 10 | The same at the head | both stop on the weak roll, goes through keeping 30-39% otherwise; pushed back 87 mm | both stop, pushed back 140-152 mm | better matches the design |
| 11 | Clone's mace heavy, half-charged, every 2.5 s on the player's sword guard | goes through every blow; the guard opens on the 3rd blow at every roll | stopped (both stop on the strong roll) until the guard opens on the 5th, 4th or 3rd blow (weak, middle, strong roll); after that it goes through | better matches the design |
| 12 | Clone's sword lights (K) once a second for 30 s on the player's sword guard | every blow stopped; the guard never opens; pushed back 11-16 mm | every blow stopped; the guard never opens; pushed back 24-33 mm | same |
| 13 | Clone's sword heavy (L) on the player's sword guard, at the chest | stopped on the weak roll, both stop otherwise; pushed back 67-91 mm | the same outcomes; pushed back 124-167 mm | changed |
| 14 | Clone's sword heavy on the player's dagger guard, dagger held low, at the head | goes through, keeping 47-61% | goes through, keeping 28-47% | changed |
| 15 | The same with the dagger held at the middle | both stop on the weak roll, goes through keeping 26-36% otherwise | both stop on the weak and middle rolls, goes through keeping 34% on the strong one | worse |
| 16 | Clone's sword heavy on the player's spear held across (F with the spear), at the chest | stopped, pushed back 56-76 mm | stopped, pushed back 54-73 mm | same |
| 17 | Clone's mace heavy on the player's spear guard held low | both stop or goes through keeping 32-50% (half-charged), pushed back 88-122 mm | stopped at every roll and charge, pushed back 56-93 mm | changed |
| 18 | Clone's mace light on the player's gloved guard (F with gloves) | both stop, pushed back 62-64 mm | both stop, pushed back 107-113 mm | same |
| 19 | Clone's sword heavy on the player's gloved guard | goes through, keeping 61-71% | goes through, keeping 68-76% | same |
| 20 | A blow under a raised high guard (it never meets the weapon) | lands on flesh | lands on flesh, exactly as before: every one of the 958 guard lines that meet no weapon gives a byte-identical reply | same |
| 21 | Player presses F just before the clone's blow: a parry. What the clone is left open for | sword 1.46 s; mace 1.76 s | sword 1.46 s; mace 1.86 s (the other weapons below). Every parried blow is still stopped with nothing cut | changed (approved) |
| 22 | A guard out of wind (3C): clone's sword heavy on the player's spent sword guard | both stop on the weak and middle rolls, goes through keeping 35% on the strong one | both stop on the weak roll, goes through keeping 26-35% otherwise | worse |
| 23 | A guard out of wind: the clone's sword light on the player's spent sword guard | stopped, pushed back 19-26 mm | stopped, pushed back 41-56 mm | same |
| 24 | A spent guard against repeated lights (drain off, 3C): how many open it | about two-thirds as many as fresh (3C's pin) | fresh 14/12/10, spent 8/7/6: still about two-thirds (my run of the 3C test) | same |
| 25 | A spent guard against repeated heavies, every 2.5 s (3C): how many open it | fresh 6/5/4, spent 5/5/5 (3C's pinned figures) | fresh 5/4/3, spent 3/3/3 (my run): a spent guard now opens sooner against heavies too | changed |
| 26 | 3D-1's pair: the clone holds sword and dagger and guards (B); the player's light on its guard | stopped, pushed back 11-16 mm | stopped, pushed back 16-22 mm (the sword, the heavier, guards) | same |
| 27 | 3D-1's pair: the player's blow on the clone's carried off-hand dagger | goes through, keeping 89-92% | goes through, keeping 99% | changed |

Of 27 rows: 10 same, 8 changed (one of them, the parry openings, already approved), 6 better match the design, 3 worse.

## Decisions already taken

- **The owner** (2026-11-16): the parry openings follow weight. Sword 1.46 s in one hand and 1.02 s in two, kept; mace 1.86 s (was 1.76); morning star 1.90 s (was 1.86); spear 1.90 s in one hand and 1.34 s in two (was 1.04 and 0.94); dagger, gloves and a bare fist 0.90 s. Your words: "yes, acceptable". (The "was" figures for the morning star and the spear are quoted from that decision; the before-table has parries by the sword and the mace only.)
- **The controller's rulings, open to you:**
  - M1: one setting lets a heavy count for more than a light in a cut's clash, because every recorded heavy travels slower than its light; without it a heavy cut would bring about what a light does, and the mace would never knock a sword guard open.
  - M2: a punch, bare or gloved, has one arm behind it, not two.
  - M5: a weapon in its active swing counts as swinging unless it is moving away with the blow (within 60 degrees of the blow's own direction); without this both crossing swings could each go through the other.
  - M6: the recorded "two equal sword cuts" are not equal (one blade met near its tip, the other near its hilt), so they are left failing rather than tuned; that one test is still set aside and waits on you.
  - The mace and morning-star heads are given the weight of an iron head of sensible size (1.17 and 1.23 kg), not of the solid drawn on screen, which would weigh about 4 kg.

## What got worse or is thin

- **Two equal sword cuts (row 7).** The design says they both stop. As recorded they do not: the player's light is stopped and the clone's goes on. The recording is lopsided rather than the rule wrong (ruling M6), but in play two lights meeting will usually have one winner.
- **The dagger guard and the gloves rest on one recorded line each, with margins of a few percent.** The dagger guard lets the low head blow through at the weak roll by 27.8% against the 25% needed; the glove stops the mace light at the strong roll by 22.1% against 25%. A small change to the guard settings flips either. And the dagger-guard example is pinned as "at most a third of the recorded blows meet the dagger at all, and the one heavy that meets it beyond its middle goes through": a bound the builder chose, not one from the design.
- **The dagger guard held at the middle (row 15)** now stops one more roll of the sword heavy than before.
- **A spent guard against a sword heavy (rows 22 and 25)** gives way more: the heavy goes through it on the middle roll where both stopped before, and repeated heavies open it in 3 blows where they took 5. The 3C test that said "about as many blows as fresh" no longer holds and was removed with a note.
- **Pushes are larger** (rows 9-13, 18): the most any guard is pushed is now 275 mm, against 170 before, and a sword heavy pushes a sword guard back 124-167 mm where it was 67-91.

## Every recorded line, counted by outcome

Before → after, per fixture (lines × 3 rolls). "None" means the blow met no weapon; those replies are byte-identical before and after in every fixture.

| Fixture | Cases | Changed | None | Goes through | Stopped | Both stop |
|---|---|---|---|---|---|---|
| player's strike lines | 42 | 0 | 42 → 42 | | | |
| 3B-1 clash lines | 12 | 12 | | 7 → 12 | 3 → 0 | 2 → 0 |
| 3B-1 clash line, the clone's mace | 3 | 3 | | 1 → 3 | | 2 → 0 |
| 3B-2 guard lines, guard raised | 1296 | 338 | 958 → 958 | 68 → 36 | 192 → 274 | 78 → 28 |
| 3B-2 guard lines, guard down | 1296 | 332 | 958 → 958 | 338 → 338 | | |
| gloves guard lines, raised | 18 | 3 | 15 → 15 | | | 3 → 3 |
| gloves guard lines, down | 18 | 3 | 15 → 15 | 3 → 3 | | |
| 3B-3 parry lines | 1728 | 460 | 1264 → 1264 | | 464 → 464 | |
| 3C wind lines | 63 | 21 | 42 → 42 | 4 → 5 | 10 → 10 | 7 → 6 |
| 3D-1 pair lines | 48 | 9 | 39 → 39 | 6 → 6 | 3 → 3 | |
| 3D-1 pair lines, guard down | 6 | 6 | | 6 → 6 | | |

"Changed" counts a case whose reply differs in anything (what was kept, the push, what the guard took, the flesh cut after the meeting). Among the raised guard lines: 60 both-stop became stopped, 22 goes-through became stopped, 13 goes-through became both-stop, and 3 both-stop became goes-through. The parry lines are all still stopped; only what the guard took moved (58-1149 before, 47-780 after) and the mace's opening.

Every case, one line each, before and after: `.superpowers/sdd/2026-11-15-stage-3d2-materials-and-weight/before-after-lines.md`.
