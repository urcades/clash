# Backlog: everything not yet built

Compiled 2026-11-17, after stage 3E was merged (`main` at cc89677 plus this
commit). This is the one place to look for what could be worked on next. It
gathers every idea, wish, unbuilt design, open question and known gap from the
documents, the ledgers, the owner's feedback log and the four design sessions'
conversations. Nothing here is decided unless it says so.

Where the detail lives:

- `docs/backlog/2026-11-17-full-inventory.md`: the exhaustive list (about 1,700
  entries with citations, grouped by source document; duplicates across groups
  are kept on purpose). Sections 1 and 2 there are the hand-merged summary.
- `docs/backlog/design-*-notes.md`: the notes the four design sessions left for
  each other.
- `docs/FEEDBACK.md`: the owner's own log (ideas 1 to 11, stats, skeletons).
- `docs/superpowers/specs/2026-11-16-dwarf-fortress-research.md`: the owner's
  research note (untracked at the time of writing).
- `docs/HANDOFF.md` section 15, "Known and left": the open points from 3E.
- Git-ignored, local only: builder checks under `.superpowers/sdd/`
  (`2026-11-15-later-ideas/`, `2026-11-15-stage-3c/`, `-3d/`, `-3e/`).

What is built: stages 1, 2A, 2B (severing, weapons, camera, eyes), 3A (mortal
player, either hand, grips, the clone attacks), 3B (clash, block, parry), 3C
(dash and wind), 3D (two hands, materials and weight, shields, buckler,
sheathing), 3E (respawn, the clever clone, the second rack, finishing blows).

---

## 1. Designed and owner-approved, not built

| Design | Plan | State |
|---|---|---|
| Bleeding and bandages | Build 1 only, and stale | Two builds: blood and stages; then bandage rolls |
| Armour and weapon damage | None | Four builds; wants "physical blows" first |
| Projectile weapons | None | Four builds: throwing, the bow, lodged items, the clone |

**Bleeding and bandages**
(`specs/2026-11-15-bleeding-and-bandages-design.md`). One blood pool per body;
wounds bleed by place and depth (graze none, limb 5 min, stump or artery 1 min,
neck 30 s, heart 15 s); stages fine, woozy, passed out, dead, shown by the body
and never a meter; three bandage rolls on a belt as physical items; blood slowly
returns once every wound is closed; a heart thrust is no longer instant.
The plan must be refreshed before building: its test key `N` and wrap key `Z`
are taken, wind (3C) now exists so wooziness should lower wind capacity, the
respawn needs blood for each new enemy, the clone's wrap rule belongs in the
clone's layer stack, and "passing out is the end" needs re-judging now that
finishing blows exist.

**Armour and weapon damage**
(`specs/2026-11-15-armour-and-weapon-damage-design.md`). Every item becomes a
20 mm voxel object with a material; armour is scuffed, dented, punctured,
rarely cleaved; weapons notch, bend and break where hit, and their reach, edge
and weight follow from what is left. Three preset suits (padded cloth, mail,
plate). Builds: items as voxel objects (no behaviour change), weapons take
damage, armour suits, then the armour stand (needs its own short design).

**Projectile weapons** (`specs/2026-11-15-projectile-weapons-design.md`). A
bow with ten physical arrows; four throwing knives on a strap; a throw modifier
that throws whatever a hand holds; arrows and thrown items stick, plug the
wound, hinder the part and can be pulled; the clone shoots, weaves and pulls
arrows.

## 2. Ordered or wanted by the owner, never designed

- **Physical blows.** Force on flesh from weapon weight, swing speed, the
  attacker's weight and strength, and falling momentum. Owner: "an overhead axe
  swing, maximally charged, done from a leap or ground above an opponent, could
  literally cleave the opponent in two". Brings an axe, a leap attack or higher
  ground, and re-records the sword pins with the owner's approval. Agreed to
  come right after 3D; it did not. Armour, stats and creatures all lean on it.
- **Stats that change the physics** (FEEDBACK 2026-11-17). Strength, speed,
  dexterity, constitution, endurance, plus size, grit, reflexes, balance,
  perception, weapon familiarity, clotting. Owner's rulings: every source
  (creature baseline, chosen build, spawn variance, growth in play); grounded in
  the body first; "Mostly invisible… A TAB menu that shows them is acceptable.
  No bars"; "Yes to the extreme"; all in one big pass. Next step: one design.
- **The Dwarf Fortress proposals**, none picked yet: (1) pain, flinch and
  stagger; (2) blood volume by tissue with major arteries (would reshape the
  bleeding design); (3) body-blow organs, retching, suffocation; (4) a combat
  report per fighter; (5) one physical momentum from size, strength and weapon
  mass (the same thing physical blows and stats need).
- **Skeletons and undead** (FEEDBACK 2026-11-17). Undead: "a humanoid that
  doesn't bleed out"; skeleton: "the body without skin or muscle, animated by
  magic". Needs bleeding and pain to exist first, and its own death rule.
- **Other creatures and bodies.** Automaton (metal skin, blue or white blood),
  orc (green, tougher), a female body shape, and non-humanoids: flying
  creatures, animals, robots, many-legged creatures, chimeras, giants.
- **Weapon lab.** Owner: "a parallel app to the current test level: a weapon
  lab that lets me or you design/model weapons… the placement of voxels, and
  assigning material/weight/whatever else to them". Depends on armour build 1
  for what a weapon file is. Grain would be 20 mm unless revisited.
- **More weapons named by the owner:** an axe; a colossal weapon (the one thing
  that cleaves plate); rapiers and glaives (piercing, good against armour).
- **Materials everywhere.** Owner: "materials should definitely be a real
  physical property. one we apply to both actors/players, armor/clothing, the
  environment, and weapons/items". Done for items; open for the environment,
  clothing as distinct from armour, and breakable wooden parts and shields.
- **A more varied arena:** vertical areas, moving surfaces, destructible items,
  hazards, cover.
- **A full, brutal soundscape:** footfalls, impacts by surface, weapon, weight
  and momentum, armour against cloth against a stump, death sounds by cause.
- **Ragdoll pieces:** bodies and severed parts on the ground movable and limp.
- **Blood obeys gravity on any surface,** including a body lying flat.
- **A status and damage log per fighter** (also DF proposal 4; the original
  design's end-of-round summary was never built either).
- **More organs** with their own effects (spleen, stomach, intestines).
- **Ticks:** would a tick-based model of time help? An open question.
- **"It should all persist":** corpses do; dropped items still vanish past 64
  pieces (`sever.max_pieces`).
- **Mercy.** The clone cowers, pleads and flees; sparing it meaning something
  is a decision the owner has not taken.
- **Healing, lightly.** Owner: "a very light healing mechanic is a small gift
  in an otherwise brutal game". Designed only as blood returning. Fire and
  cauterising ("stops only when bandaged, healed or burned") are undesigned.
- **Inventory.** Owner wanted bandages "picked up and added to your own
  inventory". Only the belt is designed; a wider inventory was never asked.
- **The clone adapting to armour, and attacking while the player heals.** Owner:
  "adapt to the weapons I pick up or the armor I wear… attacking while I heal
  would all be clever". Both wait on armour and bandages.

## 3. Proposed by Claude at the close of 3E, not yet answered

- **A run:** each kill is followed by a harder enemy (skill, boldness,
  loadout), with a count of how far you got.
- **Temperaments:** a reckless clone, a coward, a patient counter-fighter, as
  settings of the layers already built (berserker and coward were offered in
  the 3E design and kept only as the ends of the boldness dial).
- **A tidy-up pass** over section 5 below.

## 4. Open questions for the owner

- Which comes next, and whether physical blows goes before armour.
- Which Dwarf Fortress proposals to take up; whether blood loss should decide a
  fight or mostly weaken.
- **Keys.** Nobody has allocated keys across the unbuilt pieces. Needed: the
  wrap key, a throw modifier, a pull key, suit-cycling keys, several test aids.
  Free letters are few (I, M, O, U, Y, digits). Test aids could move to the
  tuning panel.
- Should a lost finger bleed as a one-minute wound?
- Real, aimable artery voxels (would change every body and re-record the pins),
  or the nerve strand standing in for the artery as designed?
- Should the sword's thrust be a true puncture in flesh? The owner noted the
  sword has "both slashing and piercing attacks".
- Should throwing be pulled forward and built early?
- "What would feel cheap" in the clone was asked and never answered. Its
  non-goals (no rack-guarding, no gloating, no kicking a dropped weapon away)
  and "never runs away for good, never gives up" are Claude's guesses; the
  second is already overridden by the desperate-clone behaviour.
- May either fighter use either rack? Built that way on Claude's call.
- The clone's weapon change is limited to once per 20 s and "when it has
  time"; the owner's word was "proactively".
- Boldness is its own dial, apart from skill; approved only with the whole
  document.

## 5. Known gaps in what is built

From 3E (HANDOFF section 15):

- The dagger and gloves are weak against a moving player; the sword lands 67 %
  on a slow strafer.
- The clone always picks the spear.
- After a shove its blows still land nothing on a held guard.
- The stomp is sent as a punch; no working hand means no stomp.
- The spear's finishing blow is a low thrust along the floor.
- A clone with a one-handed spear waits over a lying player.
- Hits on a lying body report "torso".
- The camera ignores the extra sink and the stomp's rise.
- Knees, shins and the back cannot be guarded; the server's guard has no level.
- A wound-carryover bug was reported and never reproduced.
- Nobody but the owner has seen the second rack, the two-handed clone or the
  finishing blows in a browser.

From earlier stages (the full list is in the inventory, section 4):

- Heavier weapons and shields do not cost more wind.
- A dash inside a thrust; mace head weights; breakable shields: parked.
- The clone's carried sword gets in the way of frontal cuts (3B-1).
- Sideways and backward steps draw as forward steps.
- Ribs and skull have no breaks.
- Stagger was in the original design and never built.
- The clone's walk is 1.6 m/s where the 3E design said 2.8.
- No section of the master design was written for 3E or the buckler.
- `docs/FEEDBACK.md` idea 8 (continuous enemies) is done by the respawn but not
  marked so.

## 6. Considered and not chosen

Kept so they are not proposed again by accident, and can be revived.

- **Dash:** invulnerability frames (owner: "Physical only").
- **Clone:** knowing the whole game state; a hand-written rulebook mind; the
  mind on the server; only re-arming when disarmed; disarm before the kill;
  multi-enemy fighting (owner: "not multi-enemy fighting").
- **Bleeding:** a meter; blood loss showing only at the end, or wearing you
  down the whole way; unlimited bandages; bandages on a shelf by the rack;
  a bandage that fully stops what it covers; the clone not bandaging.
- **Armour:** pieces on a stand from the start (wanted later, as build 4);
  wear per weapon or per part; 10 mm or 5 mm item voxels.
- **Projectiles:** arrows that just stay; arrows that cannot be pulled; knives
  only; a clone that is only a target.
- **Claude's calls nobody ruled on, each reversible:** aiming a bandage at a
  chosen wound; waking from a faint; a slower bleed lying down; wrapping
  another body's wounds; wielding a broken-off weapon end; repair and
  sharpening; bone damaging a blade; visors and closed helmets; armour
  encumbrance as its own number; glancing hits and arrows slowing with
  distance; projectile force as authored figures; tumbling thrown weapons
  being exactly repeatable; feints by cancelling a swing; partial sight;
  finer targets (the back, the neck, the weapon hand); learning between bouts;
  clone against clone; taunts; crossbows, slings, fire and poison arrows;
  shooting while running; ricochets; throwing the gloves or the bow.

## 7. How the designs said to order it

The later-ideas session proposed: bleeding (two builds), physical blows, armour
and weapon damage (three builds), projectiles (four builds). 3B, 3C, 3D and 3E,
which sat between them in that order, are now built. Stats, the Dwarf Fortress
proposals, creatures and the weapon lab have no place in any order yet.
