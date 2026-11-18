# What to take from Dwarf Fortress

**Status:** research, awaiting the owner's choice. It changes no code.
Asked for in `docs/FEEDBACK.md` (the 2026-11-16 entry).

**Question.** Which of Dwarf Fortress's (DF) anatomy, combat and
material-science principles would make our fight more physical and more
interesting? Which do we already have?

**Sources.** All are from dwarffortresswiki.org. The main ones are
[Combat](https://dwarffortresswiki.org/index.php/Combat),
[Material science](https://dwarffortresswiki.org/index.php/Material_science),
[Weapon](https://dwarffortresswiki.org/index.php/Weapon),
[Anatomy](https://dwarffortresswiki.org/index.php/Anatomy),
[Weight](https://dwarffortresswiki.org/index.php/Weight) and
[Density](https://dwarffortresswiki.org/index.php/Density). Supporting
pages are [Wound](https://dwarffortresswiki.org/index.php/Wound),
[Symptom](https://dwarffortresswiki.org/index.php/Symptom),
[Blood](https://dwarffortresswiki.org/index.php/Blood),
[Tissue definition token](https://dwarffortresswiki.org/index.php/Tissue_definition_token),
[Wrestling](https://dwarffortresswiki.org/index.php/Wrestling) and
[Attack types](https://dwarffortresswiki.org/index.php/Attack_types).

Players worked out the wiki's formulas by experiment, and several are
marked unverified. Treat DF numbers as shapes to borrow, not values to
copy.

Our side was read on `stage-3d` (HEAD 0e4b33f), from `game/src/` and the
arena design spec.

---

## 1. The short answer

We already have more of DF's core than expected:
- layered tissues;
- edged, blunt and piercing contact;
- an edge that turns blunt when it stops;
- severing by connectivity;
- bone that gates a part;
- a cord cut that paralyses.

Our version is often better, because it is geometric rather than rolled:
the blade's real path picks the voxels, where DF rolls for a body part.

What DF has that we lack:
- **Consequences between "hit" and "dead"**: pain, nausea, being winded,
  blood loss, being knocked down.
- **One physical momentum scale** that size and mass feed into.
- **Per-tissue data** that drives those consequences: how much blood a
  tissue carries, how much it hurts, whether it holds a major artery.

These are the parts worth taking. DF's randomness and its decorative
organs are not.

## 2. Principle by principle

The effort column uses S for one stage step or less, M for a stage, and L
for several stages.

### Already covered

| DF principle | What we have now | Gap |
|---|---|---|
| Blow walks layers outside in, losing momentum per layer | `strike.rs::resolve_halted` spends momentum voxel by voxel through skin, fat, muscle, bone and organs (`arms.rs:27-42`) | Finer than DF, which works per layer, not per voxel |
| Edged, blunt and stab differ; an edge that fails turns blunt | Edged, piercing and blunt `Contact`; a stopped blade crushes (`strike.rs:896-911`); a point only pierces in line (`thrust_cos`) | None. DF's "blunt for this layer, then edged again after it thrashes the layer" is an option we don't need |
| Contact area sets cut and crush thresholds | Zone `contact_area` feeds `spread`; width binding on edges | None |
| Severing needs every connecting tissue cut | `sever.rs::split_with` uses structural flood with `bridge_min` 3 | None. Ours is geometric |
| Bone is structural: a broken bone disables the part | `breaks.rs`, `BONE_KEEP_PM`, the break gate in `part_works` | Ribs and skull have no breaks (already parked) |
| Motor nerve cut paralyses downstream | `strike.rs::signal_of` floods from the brain; a cord cut paralyses | DF also has *sensory* nerves (numbness, no pain). That only matters once pain exists |
| Brain or heart damage kills; eyes give blindness | `schema.rs:534-577`, eye capabilities, swelling shut | DF kills on *any* structural brain damage; ours needs 5% or more. Ours suits a game better |
| Lungs limit stamina | `session.rs::lungs_pm` scales wind | DF: both lungs gone means suffocation. We have no death or collapse from lungs |
| Block and parry with what you hold | `guard.rs`, `parry.rs`, `clash.rs` | Ours is skill-based and timed; DF's is rolled. Keep ours |

### Gaps, with a recommendation for each

| DF principle | What we have now | Gap | Do | Effort |
|---|---|---|---|---|
| **Blood volume and per-tissue bleeding** (VASCULAR per tissue: skin 1, fat 3, muscle 5, lung 8, heart 10; MAJOR_ARTERIES in the throat and heart; faint below 50%, pale below 25%, dead at 0) | Bleeding is visual only (`wounds.rs::bleeds`, `class_of` by part). There is no blood pool | No blood loss at all. A design is already parked: `2026-11-15-bleeding-and-bandages-design.md` on `cc/design-later-ideas-500ea6` | **Adopt**: give the parked design DF's per-tissue vascular values and major-artery cells, instead of bleed class by part | M |
| **Pain** (receptors per tissue; bone 50, most tissue 5; ×1/×2/×3 for bruised, damaged or broken; knockout near 150) | Nothing | Hits have no effect short of breaking or killing a part | **Adapt**: pain as a short *flinch or stagger* (interrupts the windup) and a weaker grip or swing while high. **Not** a knockout, because DF's one-fracture knockout decides fights too early. Stagger was designed and never built (master spec line 207), so pain is its natural trigger | M |
| **Abdominal organs** (guts give nausea and retching that slows you, and can spill; stomach gives nausea; liver 8, kidney 8, spleen 5 and pancreas 3 are bleed sources only) | `Gut` exists and does nothing but bleed | No body-blow consequences | **Adapt**: split `Gut` into liver, stomach and intestines. Gut or stomach damage gives a retching status: the attacker sees an opening, the victim is slowed. Liver and spleen are bleeders. Skip pancreas and kidneys: they are decorative in DF too | S–M |
| **Throat and spine** (throat artery; upper spine cut means everything below stops and the body suffocates) | Neck wounds spray (visual); a cord cut paralyses but the body lives | A paralysed body never dies | **Adopt**: a throat major artery (once blood exists). A high cord cut kills slowly by suffocation, so the fight ends without a finishing blow | S |
| **One physical momentum** (M ≈ size × strength × velocity / (1 + body size / weapon mass); mass saturates; ×0.5 quick, ×1.5 heavy, ×2 against a prone target) | Two scales. The carving uses abstract `base_momentum` (sword 88/500), not weight. The clash uses grams × speed (`clash.rs:458`) | Weight and body size can't change damage. That blocks giants, animals and a "tougher orc" | **Adapt**: derive `base_momentum` from wielder size × strength × weapon velocity with DF's saturating mass term, calibrated so today's sword reproduces exactly. **Needs the owner**: "the sword does not change" is pinned | L |
| **Material yield, fracture and strain** (shear and impact pairs; strain at yield: rigid plate absorbs 98–99% of a blow that fails; elastic mail absorbs nothing but blunts) | Tissues have yield, cost and absorb but no strain. Item materials have unused yields (`arms.rs:65-71`) | Armour does not exist. Its design is parked (`2026-11-15-armour-and-weapon-damage-design.md`) | **Adapt, when armour is built**: add strain at yield to the unified material table, so mail and plate behave differently. **Skip** DF's "lower impact yield is better armour", which is a quirk | M (with armour) |
| **Size and mass in contact** (bigger mass wins charges, grapples and knockback; a ×2 hit against a prone body) | Guard push and parry knockback scale with weapon weight only | Body mass plays no part | **Adapt** with momentum: a body mass per creature feeds knockback, push and (later) charge. Prone or downed comes with ragdolls (feedback idea 2) | M |
| **Healing and infection** | None | None | **Skip**: arena fights are minutes long | — |
| **Wrestling, lodged weapons, latching bites** | `H` lets the clone take your hand | No grabs | **Later**: lodged spear or dagger is a strong fit for our physics. Wrestling waits for non-humanoids (idea 11) | L |
| **Blow-by-blow combat report** ("the bolt tears the muscle", "an artery has been opened", "gives in to pain") | One shared event log | Owner wants a log per combatant (feedback idea 4) | **Adopt** DF's report grammar per combatant: who, with what, which part, which tissue, which consequence | S |

### Skip

These are DF features we should not copy.

- **Random hit location, coverage and squareness rolls.** Our path
  geometry already decides where a blow lands. Rolls would break the
  design principle "physical, not abstract". We keep the one roll we
  have (±15% momentum, `session.rs:38-58`).
- **Decorative organs.** Add an organ only if damaging it changes the
  fight.
- **Pain knockout and perfect finishing blows.** They snowball, and one
  fracture decides the fight.
- **Equal-metal blades never cutting.** DF's armour table turns fights
  into a lookup of which metal beats which. Tune ours so a good edge can
  still win.
- **A global tick for combat** (feedback idea 5). DF's 3:3 prepare and
  recover ticks exist for a pausable, turn-paced game. Ours is
  event-driven on the server with a 15 ms movement step in the browser,
  and timed parries need real milliseconds. Revisit a fixed server step
  only for things that run on their own over time: bleeding drain,
  ragdolls, moving hazards. For those, a fixed step (for example 50 ms)
  for *simulation* is reasonable. Blows should stay event-driven.

## 3. Proposals, ranked

Each proposal is ranked by how much it would improve the fight, and
tied to the feedback items it serves.

1. **Pain, flinch and stagger.** Per-tissue pain receptors. A blow
   over a threshold interrupts the windup and briefly weakens the
   victim's grip and swing; bone hurts most. This adds the missing
   middle between a scratch and a severed arm, and directly improves
   how a hit *reads*, which is the owner's stated priority. *Serves:*
   attack feel; idea 4 (pain shows in the log).
2. **Blood volume with per-tissue vascular values and major arteries.**
   Build the parked bleeding design with DF's data: throat, heart and
   thigh arteries spray and kill in seconds; muscle drains slowly; skin
   barely bleeds. Faint below 50%. *Serves:* idea 1 (blood that matters
   is worth showing well), idea 4, and the anti-goal "blood volume is
   the only pool".
3. **Body-blow organs.** Split `Gut` into liver (bleeds), stomach and
   intestines (retching that slows the victim and opens them). A high
   cord cut suffocates the body; both lungs gone suffocates it too.
   *Serves:* idea 6 directly.
4. **Per-combatant combat report in DF's grammar.** Cheap once 1–3
   exist, and the place their consequences become legible. *Serves:*
   idea 4.
5. **One physical momentum from size, strength and weapon mass.** Large
   and risky, because it touches the sword pin. It is also the only
   route to creatures whose size and strength actually change the
   fight. Do it before creature variants, not before 1–4. *Serves:*
   ideas 9–11; later armour.

Strain at yield for armour (rigid against elastic) rides along with the
parked armour design and is not ranked on its own.

## 4. Where DF conflicts with our design principles

- **"Physical, not abstract":** DF's per-hit rolls for location,
  coverage and squareness are abstract. Recommendation: don't adopt
  them.
- **"No health bars, no hit indicators":** a pain or blood readout
  must not become a bar. Pain shows as flinch, slowed limbs and gasping.
  Blood shows as pallor and the pool on the floor. The combat report is
  the owner's own request (idea 4), so it is allowed, but it should
  describe what happened rather than give numbers.
- **"One rule for both bodies":** all proposals apply to both bodies
  through the same code.
- **"The sword does not change":** proposal 5 would re-derive the
  sword's momentum. It must reproduce the pinned sword exactly, or the
  owner must rule to re-record the pin.

## 5. Open questions for the owner

1. Pick which proposals to take up, and in what order. The suggested
   order is 1 → 2 → 3 → 4, with 5 before any new creature types.
2. Should pain ever knock a fighter out (DF), or only stagger and weaken
   them (recommended)?
3. Should blood loss be able to decide a fight on its own, or mostly
   weaken (fainting below 50%)?
