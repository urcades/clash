# Owner feedback and ideas

A running log of ideas and feedback from playing the game. Newest session
first. Items are ideas, not commitments: when one is taken up, note the
stage or spec it went into next to it.

Earlier ideas (from `HANDOFF.md`): bleeding consequences and bandages,
armour that dents, weapons taking damage, projectile weapons (bow, thrown
knives).

---

## 2026-11-17 — idea: skeletons and undead

**Status:** idea, not designed yet. It belongs with the other creature
types (2026-11-15 ideas 9–11).

**The idea (owner).**
- **Skeleton:** the body without skin or muscle, animated by magic.
- **Undead:** a humanoid that doesn't bleed out. The current clone is
  already very close to ideal undead behaviour.

**Notes for whoever designs it (agent):**
- **Undead is mostly the absence of systems we haven't built yet.**
  Today no body has a blood pool, pain or stagger, so every body is
  effectively undead. Once bleeding and pain land (Dwarf Fortress
  research, proposals 1–3), "undead" becomes a creature flag that
  switches them off. An undead fighter stops only when parts are
  destroyed: severed, crushed or paralysed. Wounds may still drip for
  the look of it.
- **Undead need their own death rule.** Today death is brain, heart or
  head loss (`strike.rs::record_deaths`). Options are to keep the brain
  and head only (heart loss doesn't kill), or to make destruction the
  only end.
- **A skeleton needs a new source of the signal that animates it.**
  Signal floods from the brain through nerve voxels (`strike.rs::signal_of`),
  and a skeleton has neither. One option: a magic "animating" core,
  for example the skull or a rune in the chest, from which signal floods
  through *bone*. Crushing the core ends the skeleton, and a limb cut
  off from the core drops.
- **Much of how a skeleton fights would come free from existing data:**
  - Bone shrugs off edges (`shear_y` 115) but crushes more easily
    (`impact_y` 40), so maces and morning stars beat swords without a
    special rule.
  - With no flesh, a spear or dagger thrust can pass through the gaps
    between ribs. Path geometry already decides that.
  - Severing is a structural flood, so knocking out a joint drops the
    limb.
  - The fracture code (`breaks.rs`) applies directly.
- **The skeleton is light.** Without muscle mass it should be easy to
  knock back (the size/mass stat) and weak, unless magic stands in for
  strength. Grounding stats in the body suggests both.
- **Looks:** bone colour for the skeleton. Undead could have grey or
  rotted skin and dark, slow-dripping blood. Both are variants of the
  current sculpted body, so the sculpt can be reused: a skeleton is the
  existing body with the skin, fat and muscle voxels removed.

---

## 2026-11-17 — idea: stats that change the physics

**Status:** idea, not designed yet. The owner has answered the open
questions (see the end of this entry). Next step: one design spec for all
the stats together.

**The idea (owner).** Fighters have stats that change physical aspects
of the fight, not hidden numbers:
- **Strength / muscle:** weapons feel lighter and land with more force.
  A sword bites deeper. At high strength a light attack could cleave
  armour, break weapons or cut a body in half.
- **Speed / agility:** faster movement and faster attacks (more damage
  per second).
- **Dexterity:** higher jumps; leaps and dashes cost less effort.
- **Constitution:** body tissue is tougher and harder to damage;
  bleeding out takes longer.
- **Endurance:** tires less often and less quickly.

**Further stat ideas (agent):**
- **Size / mass:** body scale. Longer reach, more weight behind blows
  and pushes, harder to knock back, bigger target. This is the stat
  behind giants, children, animals and orcs (feedback ideas 9–11).
- **Grit / pain tolerance:** how much pain it takes to flinch or stagger
  (Dwarf Fortress research, proposal 1). A gritty fighter keeps swinging
  through a broken arm.
- **Reflexes:** how fast the guard rises (now 120 ms) and how wide the
  parry window is (now 240 ms). This makes defence a stat, separate
  from attack speed.
- **Balance / footing:** resistance to guard push, parry knockback and
  (later) knockdown. This is separate from mass: a light fighter can
  have good footing.
- **Perception:** field of view and how early an incoming swing can be
  read, for example how far the camera or the clone AI sees. It pairs
  with the existing eyes and blindness.
- **Weapon familiarity:** per-weapon skill that grows with use: a
  tighter swing, shorter windup, better edge alignment. This is the only
  stat that would change in play rather than at spawn.
- **Clotting / recovery:** how fast wounds stop bleeding and how fast
  wind returns. This could be part of constitution, or separate.

**A suggestion: let the body be the stats.** Our design principle is
"physical, not abstract", so as far as possible a stat should *be*
something in the voxel body rather than a multiplier on top of it. Dwarf
Fortress does this: muscle thickens with strength and fat with stored
energy.
- **Strength** is muscle thickness: more muscle voxels on the arms and
  torso. More force *and* more meat to cut through.
- **Constitution** is tougher tissue, through denser or thicker skin
  and bone, plus a larger blood volume.
- **Size** is the scale of the sculpted body.
- **Endurance** is the size of the lungs; lungs already set wind
  (`session.rs::lungs_pm`).

Wounds then lower stats on their own. A cut bicep is a weaker arm, a
holed lung is less endurance, and blood loss is less of everything. A
stat that can't be grounded in the body (reflexes, perception,
familiarity) stays a plain number on the fighter.

**Where each stat would plug into today's code:**

| Stat | Hook now | Note |
|---|---|---|
| Strength | `strike.rs::start_momentum` (`base_momentum`, `force_pm`); clash `arm_g` 6 kg per arm (`clash.rs`) | The carving's momentum is abstract and ignores weight. A clean strength stat needs the single physical momentum scale (Dwarf Fortress research, proposal 5, where momentum ∝ strength). "The sword does not change" is pinned, so default strength must reproduce today's sword |
| Speed / agility | Attack rows' windup, active and recover times (`arms.rs`); run speed (`game/client/movement.js`) | Faster swings already add momentum through `speed_gain`, so agility also raises damage a little |
| Dexterity | Jump and dash in `movement.js`; wind cost of dashing (`wind.*` knobs) | Dash i-frames were planned for 3C |
| Constitution | Tissue rows in `arms.rs:27-42` (`shear_y`, `impact_y`, `absorb_pm`); blood volume (parked bleeding design) | Scale per body, not globally, so both bodies still run one rule with different data |
| Endurance | `wind.*` knobs, `lungs_pm` | Wind is browser-only today; the server only reads the wind figures it is sent |
| Size / mass | `voxels.rs::sculpted` (body scale); clash and guard weights | Every rig length, reach and camera assumption scales with it. This is the largest change |
| Grit | The pain and stagger proposal (not built) | — |
| Reflexes | `guard.rs` rise time, `parry.window_ms` | — |
| Balance | `guard.rs::take` push, `parry` knockback | — |

**Owner's rulings (2026-11-17).** These answer the open questions the
entry first posed.
1. **Where stats come from: all of these.** A creature type sets a
   baseline (orc, automaton), a build is chosen before the fight, the
   values are varied when a fighter spawns, and they grow in play. The
   design should layer these sources rather than pick one.
2. **Body-grounded first.** Strength is muscle in the body. Use a mix
   with plain numbers where that is easier to reason about or adds more
   to the game. The split suggested above (body-grounded where possible,
   plain numbers for reflexes, perception and familiarity) is in line.
3. **Mostly invisible.** Stats are felt and seen in play. A TAB menu
   that shows them is acceptable. No bars.
4. **Yes to the extreme.** A strong enough fighter can cleave armour,
   break weapons, or cut a body in half with a light attack.
5. **No order between stats.** Design and build them all in one big
   pass, eventually. Strength still needs the single momentum scale
   (Dwarf Fortress research, proposal 5), so that change is part of the
   pass or comes just before it.

---

## 2026-11-16 — research task: what to take from Dwarf Fortress

**Status:** done 2026-11-16 →
`docs/superpowers/specs/2026-11-16-dwarf-fortress-research.md`. The owner
still needs to pick which proposals to take up (§5 of that doc).

**Goal.** Find out which of Dwarf Fortress's anatomy, combat and
material-science principles would make our arena fight more physical and
more interesting, and which ones we already cover. The output is a
recommendation the owner can approve, not an implementation.

**Sources, in priority order** (read the first one closely):
1. Combat (the most important): https://dwarffortresswiki.org/index.php/Combat
2. Anatomy, especially head organs: https://dwarffortresswiki.org/index.php/Anatomy#Head_Organs
3. Weapon: https://dwarffortresswiki.org/index.php/Weapon
4. Weight: https://dwarffortresswiki.org/index.php/Weight
5. Density: https://dwarffortresswiki.org/index.php/Density
6. Material science: https://dwarffortresswiki.org/index.php/Material_science

Follow the links from these pages where they bear on the questions below.

**Read our side first,** so the comparison is against what exists:
- Design: `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`
  (tissues, weapons and their zones, momentum, `pierce_cost`) and the
  later stage specs in the same folder.
- Code in `game/src/`: `anatomy.rs` (body parts, tissues, organs),
  `strike.rs` (how a blow resolves), `arms.rs` (weapon zones, momentum),
  `wounds.rs`, `sever.rs`, `breaks.rs`, `caps.rs` (what damage takes away).

**Questions to answer:**
- How does DF resolve a blow: edged versus blunt, contact area,
  momentum, what each layer (armor, skin, fat, muscle, bone, organ) does,
  and when the blow stops? How does that compare with `strike.rs`?
- Which DF material properties (shear and impact yield/fracture, strain,
  density, weight) map onto our tissues and weapons, and which ones are
  missing that would change outcomes we care about?
- How do weight and density change a weapon's force and a creature's
  size? Is that a path to giants, animals and other bodies (ideas 9–11
  below)?
- Which organs does DF model, and what does damaging each one do
  (bleeding, pain, nausea, suffocation, loss of a sense, death)? Which
  would make good next organs for us (feeds idea 6)?
- Which DF wound effects (pain, bleeding, nausea, stunning, fainting,
  dizziness, infection) would read well in a real-time fight?
- What does DF do that suits a turn- or tick-based simulation and would
  not carry over to our real-time one? (Feeds idea 5.)

**Deliverable.** A short spec-style document in
`docs/superpowers/specs/` that has:
- a table: DF principle → what we have now (file and function) → gap → recommendation (adopt, adapt or skip) → effort (S, M or L);
- three to five proposals ranked by how much they would improve the fight, each tied to the feedback items below that it serves;
- anything in DF that contradicts our design principles in `HANDOFF.md`, flagged.

Summarise the wiki in your own words with links back; don't copy its
pages in. When the deliverable is written, link it here and set the
status to "done".

---

## 2026-11-15 — play session (during stage 3B)

### Blood and gore
1. **Blood runs down any steep surface.** Blood already streaks down
   player bodies; make it a general rule of blood + surface + gravity.
   A body lying flat streaks the way gravity points, not along the body's
   own "down". Blood sprayed on walls drips down them.
2. **Ground pieces become ragdolls.** Bodies and severed parts on the
   ground are inert now; they should be movable and ragdoll-like.

### Sound
3. **A full, brutal soundscape.** Detailed and specific: footfalls;
   impacts that vary by surface, weapon, weight and momentum; whether
   the blow lands on armour, cloth or a bloody stump; death sounds that
   depend on how the death happened.

### Interface
4. **A status/damage log per combatant.** Track statuses and damage
   for the player and for each opponent separately, rather than the
   single shared event log there is now.

### Simulation
5. **Consider ticks.** Would a tick-based model of time help anything?
   (An open question to look into, not a decision.)
6. **More organs.** Brain, heart and lungs exist; add more, each with its
   own effect when damaged. Example from Dwarf Fortress: a ruptured
   spleen, stomach or intestines can make the creature vomit or fall ill.

### Arena
7. **More varied arena.** Vertical areas, moving surfaces, destructible
   items, hazards that hurt you if you wander near them.
8. **Continuous enemies in the test arena.** When an enemy dies, another
   streams in or appears, so there's no need to press R after every
   kill; this also tests what long fights feel like. R stays as a full
   reset.
   **Done:** stage 3E, the respawn (`HANDOFF.md` section 15).

### Creatures and bodies
9. **Variants on the current body.**
   - Automaton: the clone with metal skin, grey like the weapons, and
     blue or white blood.
   - Orc: green skin, possibly tougher.
10. **A female body shape**, for players or enemies, for variety.
11. **Non-humanoid creatures** that obey the same combat physics:
    flying creatures, animals, robots, many-legged creatures, chimeras,
    giants.

## 2026-12-09: after playing weather and light (generation 37)

"so far this is playing extremely well - the new effects add an incredible
new foreboding/dramatic mood to the game." Nine things, each fixed in
generation 38 (weather design, section 15):

- Blood on snow: "i'd expect sprays, gibs, bleeding to all affect + coat
  snow voxels as though they were physical surfaces"; a kill seemed to
  "melt" a tract of snow.
- Shadows "harder than I'd expect them to be".
- Snow doesn't settle on bodies, the gate top, racked weapons, or the
  player standing still.
- Ground snow gathers "in coarse sheets"; finer, if performant.
- From the ring's middle the torch-lit edges darken: "it's almost like
  lack of local lighting dims the entire scene".
- Breath "could have less opacity, so they feel more like 'mist'".
- "I'd prefer if flames were blocky and voxel-like, while producing the
  same lighting effects."
- Melee swings at walls and floors make no sound and no marks, unlike
  walking into walls or dragging a sword along them.
- The ring's floor "terraced/sloped from the walls, so that a small pool
  of water could accumulate if it was raining hard enough" (a side-view
  drawing: three shallow steps down to the middle).

## 2026-12-09: an idea for the backlog

- "some combination of strength and agility (do we have dexterity as a
  stat?) should play into the 'charge up' times used to charge swings to
  max velocity, or pull back arrows to max draw"
- "at altars, I'd like the ability to spend points to regenerate critical
  damage done to limbs that can't be simply wrapped or heal after a bout -
  like spending points not on stats, but on prosthetics that replace limbs,
  perhaps ones made from different materials, or with different
  capabilities - like i can imagine an expensive fully steel arm that can
  actually grasp weapons, or a coarser/cheaper hook/blade hand. Same
  principles should apply to arms and legs alike. this is a rough idea, it
  should be refined later"

## 2026-12-09: spikes, after deathmatch slice 1

- "I'd want spikes to be a lot more devastating, longer spikes the entire
  length of the body that do guaranteed maximum penetration damage, like long
  gunshot wounds. Landing on spikes should have a very real possibility of
  bisecting a player or instantly destroying their brain/spine"
- "Falls from 8m should also be pretty devastating, the bike inside the legs
  should pierce through the skin from the inside - maybe we slot this in for
  body physics refinements later"
- Should plate stop a spike? "I'd say nothing should stop them, they're
  intended to be a hard barrier around the level, and a definite death"
  (built: spikes design, section 6).

## 2026-12-09: solid bodies and pushes

- "it's actually possible for me to run entirely through an opponent"; "one
  of my hopes is that it's actually possible to forcibly push other players
  off of surfaces, whether this is an extension of recoil or parrying or
  shield pushes, like shield bashes"; "maybe the haft or the flat of the
  blade or the sheer act of swinging forcibly pushes the opponent
  backwards"; "we introduce true player-to-player collision and the pushback
  mechanism that I've described."
- Answers in the design talk: solid always and pushed by weight and strength
  ("Yes to both"); "Every blow pushes"; "Whatever meets"; knockdowns "Yes, by
  balance"; the minds push on purpose ("Yes"); build it before the bots ("I
  approve"). Built: bodies-and-pushes design, section 11.

## 2026-12-10: performance, and Fold3 at the core

- "Are there any cross-cutting performance /optimization passes we can make to
  this game? Anything that'd significantly cut down on computational overhead?
  Any algorithmic improvements we could make?"
- "One of the cornerstones, and you could say one of the primary purposes of
  this project, is to demonstrate Bog, otherwise known as Fold 3, as a core bit
  of infrastructure that facilitates a lot of the interaction and kind of
  durability of play and of information and data within the game. To what
  degree is Fold 3/Bog still a significant part of the infrastructure that
  comprises this game?"
- "I'd like you to basically, in one single pass, address every single one of
  the major performance issues that you noted. Once we've gone ahead and fixed
  these to the best of our ability, I'd then like to revisit how we could start
  to bring more of the game into Fold 3/Bog to truly demonstrate it as a core
  part of the data infrastructure that informs the design of this game."
  Approved: "I approve , resets are fine." Then, after slice 5: "Stop here".
- "I'd be curious about a before/after on performance. Like I want to
  understand if meaningful performance gains have been had as a result of
  these changes"
- Rules as data: "rules as data seems to be an interesting way to proceed";
  pointed to Blocks, Clash's predecessor, for how it handled these things
  (flowerpanel-gallery). Answers in the design talk: "I think doing whatever
  seems most performance-optimized is the ideal path here" (two stores); the
  server judges falls ("yes"); the match in the durable store ("yes, let's do
  this"); warmth by the server ("yes, if it results in better
  performance/optimized gameplay"); blows rewound ("yes, if there's no
  performance impact on the speed of gameplay + hit registering"). Approved:
  "I approve". Built: rules-as-data design, section 13.
