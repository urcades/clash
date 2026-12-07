# Creatures

**Status:** approved by the owner 2026-12-07 ("I approve"), with the open questions' guesses as they stand. Building on `creatures`: slice 1a (the woman) deployed for play first, then 1b (the orc), then slices 2-5 in one go.

Project 8 in `docs/BACKLOG.md`. It takes in FEEDBACK 2026-11-15 ideas 9
(variants on the current body: an automaton, an orc) and 10 (a female body
shape), and FEEDBACK 2026-11-17 "skeletons and undead". Idea 11 (beasts
that are not humanoid) stays out (owner, answer 1).

Lines marked **(owner)** are the owner's answers from the design
conversation of 2026-12-07. Lines marked **(call)** are calls the main
session made and stated to the owner, who did not object. Lines marked
**(guess)** are this design's own, for the owner to check.

The design leans on what is already built: the stats builds and the
sculpt's `Shape` (project 4), the undead switch and the `profiles` row that
blood, pain and the insides left as the creature hook (project 5), worn
armour, dents and the strip line (project 6 and project 11's slice 5),
water, fire and oil (project 10, part 2), and the limp, down and crawling
body, the harms and the after-fight report (project 11). Where those
designs and their "what was built" sections differ, the built sections
are what this design reads.

## 1. What the owner asked for

1. **Scope, B.** **(owner)** The body variants (an orc, an automaton, a
   female body shape), plus the undead and the skeleton. No non-humanoid
   beasts in this project.
2. **Who is a creature, A: the opponent only, for now.** **(owner)** The
   player stays human. The one exception is the female body (item 8).
3. **Mobs, B: creatures first, mobs next.** **(owner)** "'mobs' that linger
   in certain parts of the testing level, in addition to the current
   duelist/enemy/opponent. Like skeletons in the basement or in one corner
   of the map, an orc in the tower, etc. Enemies that respawn in could also
   spawn in as one of these creature types, in addition to humanoids".
   - **This reverses an earlier ruling.** "Considered and not chosen" in
     the backlog lists "fighting several enemies at once (owner: 'not
     multi-enemy fighting')". That ruling (stage 3E, 2026-11-16) is
     reversed: mobs are wanted.
   - Mobs are their own project, straight after this one: several bodies
     at once, home areas, mobs and the duelist meeting, and logs with more
     than one enemy.
   - Nothing here may be built in a way that blocks mobs. Section 13 names
     the two-body assumptions in the code that the mobs project will lift,
     as seams.
4. **The undead, A, with C for later.** **(owner)**
   - No bleeding out, no pain, no breath: it doesn't drown or choke.
   - It ends only when the brain is destroyed or the head comes off. Heart
     loss and cuts don't end it.
   - It fights on with parts off, and crawls with its legs gone.
   - Severed parts that stay alive (a hand that keeps gripping) go on the
     side list.
   - Wounds may still drip dark blood, for the look.
5. **The skeleton, B: a chest core.** **(owner)**
   - The body without skin, fat or muscle.
   - A glowing core or rune behind the ribs is the source of the signal
     that moves it, flooding through bone instead of nerves.
   - Breaking through the ribcage, or a thrust through the gaps between
     the ribs, reaching the core ends it.
   - A limb knocked loose at a joint, so that no bone joins it to the core,
     drops.
   - Beheaded, it fights on blind, swinging at sound.
   - It is light, so easy to knock back. Bone shrugs off edges and crushes
     easily, so maces beat swords with no special rule.
6. **The automaton, C: a machine all through, and it can be taken apart.**
   **(owner)**
   - Metal plates over a frame; dark oil for blood; a pump for a heart; a
     clockwork core for a brain.
   - No pain, no breath, no drowning or choking, no bandaging.
   - It leaks oil, and slows and seizes as the oil runs out. It ends when
     the core is smashed or the oil is gone.
   - Blunt blows dent and jam its joints; a jammed joint locks that limb.
     Blades mostly glance off.
   - It sinks like plate. Fire heats its metal, and its oil burns.
   - Plates can be pried or knocked off to bare the frame.
7. **The orc.** **(owner)** "The orc might by default be specified as the
   muscled or herculean or pudgy specification of humanoid, but with
   tougher skin + more muscle density + more grit". It is green, and
   otherwise a living body like the human.
8. **The female body.** **(owner)** "base the female humanoid closely off
   the existing male humanoid, but give additional curvature, hip voxels, a
   visible breast, and so on. in the character select screen, a female
   shape should be able to be selected, and female opponents can now enter
   the randomized draw/spawn".
   - The player can choose it, the exception to item 2. It follows the same
     rules as any human body.
9. **Spawn mix, B: mostly human.** **(owner)** Humans, orcs and female
   bodies are common; the undead, the skeleton and the automaton are rarer,
   so they stay a surprise. The tuning panel can pin one kind for testing.
10. **The clone's mind by kind.** **(call)**
    - **Undead:** never flinches, cowers or flees; never bandages; crawls
      after you with its legs gone.
    - **Skeleton:** doesn't bandage. Headless, it fights blind, turning to
      sounds.
    - **Automaton:** doesn't bandage or flee; slows as its oil runs low or
      its joints jam.
    - **Orc and female:** fight as the clone does now.
11. **Build, B: two playtests.** **(owner)**
    - Slice 1, the female body and the orc, with the female shape in the
      chooser, is played first. The owner wants a flop deploy (`flop bog
      deploy`) as soon as the female body is in.
    - Then slices 2 to 5 in one go: the undead; the skeleton; the
      automaton; the spawn mix and the clone's mind by kind.

## 2. Goals and non-goals

Goals
- A body has a kind, and the kind is data: its voxels, its matter, what
  flows in it, what keeps it alive, what it feels. The rules that judge a
  blow stay the same rules.
- Five kinds and two forms: the human (male and female), the orc, the
  undead, the skeleton and the automaton. Each fights by the player's own
  swing, contact and strike code.
- What each kind can still do follows from what is left of it, as for the
  human: a skeleton loses a forearm to a mace, an automaton locks an elbow,
  an undead crawls on with its legs off.
- The player can be a woman. Every new opponent is drawn from a mix.
- Built so that mobs, the next project, can add bodies of any kind.

Non-goals
- Beasts that are not humanoid; giants; a body with its own rig or height
  (side list). Every kind here keeps the human's 16 parts, joints and rig.
- The player as an orc, an undead, a skeleton or an automaton (owner: for
  now).
- Several enemies at once (the mobs project).
- Severed parts that stay alive (side list, owner).
- Any number or bar on screen for a body.

## 3. How a kind is represented

### 3.1 Today

- **One body, its shape by figures.** `sculpt.rs` describes one body as
  signed-distance primitives; `sculpt::Shape { frame, muscle, fat }`
  (factors, exactly 1 for the default) grows its radii. `voxels.rs`
  samples it into 16 part fills (`voxels::fills()` for the default,
  `voxels::fills_for(build)` for any build, kept per
  `Build::shape_key() = [frame, muscle, fat]`, 64 at most).
- **A build** (`build.rs`) is five figures per mille (frame, muscle, fat,
  endurance, speed), stored as `tuning` rows `body.<id>.<figure>`, not a
  row type. `build::NAMED` holds the six named bodies (default, slight,
  emaciated, muscled, herculean, pudgy). `build::roll(seed)` draws a new
  opponent's figures over the whole ranges.
- **Tissues are slots.** `schema::Tissue` has 17: Skin, Fat, Muscle, Bone,
  Nerve, Brain, Heart, Lung, Gut, Armor, EyeLeft, EyeRight, Artery,
  Stomach, Intestine, Liver, Spleen. The wire and the page index them by
  position. Artery and the gut's four organs are relabelled cells: they
  cut and weigh as Muscle and Gut, and only their rules tell them apart.
- **Matter per tissue, one table for every body.** `arms::MATERIALS` seeds
  `materials: Table<Tissue, Material>` (shear and impact yield and fail,
  absorb). A strike reads it into a map (`strike.rs`, the strike's
  `materials` before `resolve_halted`) and judges every body through one
  closure, `&dyn Fn(Tissue) -> Material`. Weight is `build::voxel_mg(tissue)`
  (density × 8 cm³), one figure per tissue for every body; it feeds
  `build::body_weight_g`, `fall::mass_g` and `water::density`.
- **The creature hook.** `schema::Profile { undead, clotting, grit }`, a
  `profiles` row per body id. Its comment names it the creature hook. The
  undead switch (the `` ` `` menu; the `undead <body> <0|1>` line,
  `blood::set_undead`) is read by `blood::settle` (no faint, no death),
  `blood::knock_out` (none), `pain.rs` (no pain, no surge), `organs.rs` (no
  retching, no suffocation), `water.rs` (no drowning) and `fire.rs` (no
  choking). The `blood` frame carries it, and the page's `Stage.depth`
  gives an undead body no woozy stage.
- **What keeps a body alive is fixed.** The fold3 views in `schema.rs`
  (`declare_caps`) decide ALIVE and CONSCIOUS from Brain and Heart against
  constants: `BRAIN_ALIVE_PM` 950, `HEART_ALIVE_PM` 500, `BRAIN_SOUND_PM`
  270, `BRAIN_KEEP_PM` 500. The heart's comment says why the undead die of
  heart loss today: "One limit for every body, the undead included (a view
  cannot read a body's profile)". `caps::conditions_of` counts three
  conditions for ALIVE: both organs kept and the brain sound.
- **The signal is the nerve's.** `strike::signal_of` floods from intact
  Brain through face-joined intact Nerve and Brain; a part with
  `anatomy::PARTS[p].nerve` false (fingers, feet) takes its rig parent's.
- **Deaths.** `Blow::record_deaths` (`strike.rs`) writes a death for a body
  that lost ALIVE in the strike: Head (a piece holds more than half its
  head), Halved (a cut freed its hips: it writes a `down` DEAD row
  itself), Heart, else Brain. Bled and Suffocated come from `blood.rs` and
  `organs.rs`.

### 3.2 A body's kind and form

- **`Profile` gains `kind: u8` and `form: u8`.** Kinds: 0 human, 1 orc, 2
  undead, 3 skeleton, 4 automaton. Forms: 0 male, 1 female. No row is a
  male human, as today.
- **`undead` goes into `kind`.** Every reader of `Profile::undead` reads
  the kind's own flags instead (3.3). The `undead` line stays as a test
  aid, meaning "kind 2" or "kind 0".
- **A kind belongs to a body id, never to "the clone".** Every lookup is
  `creature::of(r, body)`. A corpse gets its dead body's profile row under
  its own id when `respawn::lay_corpse` makes it (as it gets its figures
  today, `build::write(tx, id, &figures)`), so a blow on an undead corpse
  is judged as undead matter. This is a seam for mobs (section 13).
- **(call)** The form is a property of the sculpt, not a kind: a female
  human is kind 0, form 1. Only humans and the undead take form 1 in this
  project (**guess**: the undead is a dead human); the orc, the skeleton
  and the automaton are male-formed for now (side list).

### 3.3 The kind's rows (`creature.rs`, new)

A const data module, as `armour::spec` is, one row per kind. All ints or
flags; nothing stored but the kind number.

| | human | orc | undead | skeleton | automaton |
|---|---|---|---|---|---|
| sculpt | human | human | human | bone only, core in the chest | no skin or fat; slots renamed |
| fluid | blood | blood | dark blood, oozing | none | oil |
| pool | `bleed.ml_per_kg` | as human | as human | none | `auto.oil_ml` |
| faints from loss | yes | yes | no | – | no |
| ends when dry | yes | yes | no | – | yes ("seized") |
| clots, takes bandages | yes | yes | no | no | no |
| pain, surge, flinch | yes | yes | no | no | no |
| breathes (drowns, chokes, retches, is knocked out) | yes | yes | no | no | no |
| vital slots (3.6) | brain, heart | brain, heart | brain | brain (the core) | brain (the core) |
| cut in two ends it | yes | yes | no | no | no (its oil pours out) |
| signal through | nerve | nerve | nerve | bone | nerve (its linkage) |
| burns (chars) | skin, fat, muscle | as human | as human | nothing | nothing; its oil burns |

- **Slot names per kind**, for the readout (section 11): the automaton's
  Bone is its frame, Muscle its works, Nerve its linkage, Brain its core,
  Heart its pump, Lung its oil tank, Artery its oil lines, the eyes its
  lenses; the skeleton's Brain is its core, its eyes the lights in its
  sockets.
- **Colours per kind** live on the page (3.8).
- **(call)** No new `Tissue`. A kind gives each existing slot its own
  matter, weight, name and colour; what a slot does in the rules stays.
  The automaton's pump is the Heart slot, so a wound to it is the fastest
  drain, as a wound to the heart is; its core is the Brain slot, so
  `brain_sound` and the knock-down to the core work as they do. This keeps
  the wire's tissue index, the pinned looks and every exhaustive `match`
  on `Tissue` as they are.

### 3.4 A kind's voxels

- **`voxels::fills_for` takes a make**: `(kind, form, build)`. The cache
  key grows from `[frame, muscle, fat]` to `[kind, form, frame, muscle,
  fat]`. The default make (human, male, default build) is `fills()`, voxel
  for voxel.
- **A kind's fill is the human fill for its form and shape, passed
  through the kind's step:**
  - human, orc, undead: unchanged (the orc and the undead differ only by
    matter, colour and rules);
  - skeleton: keep Bone and the eyes; drop the rest; lay the core
    (section 7);
  - automaton: drop Skin and Fat; relabel Stomach, Intestine, Liver and
    Spleen back to Gut (its works have no organs) (section 8).
- **Every reader of spawn fills reads the body's make.** Today they read
  by build: `breaks::spawn_rows_for` and `sever::whole_rows_for` take the
  build, and fall back to the default body's rows (`breaks::spawn_bone`,
  `sever::spawn_rows`) for the default shape. Under kinds they must read
  the make, or a skeleton's rows would be judged against a human's. The
  callers are in `armour.rs` (7), `sever.rs` (3), `growth.rs` (3),
  `breaks.rs` (2), `bodies.rs` (2), `build.rs` (2), `anatomy.rs`,
  `session.rs`, `strike.rs` and `wire.rs`.
- **Weight is the voxels'** at the kind's densities (3.5), so the
  skeleton is light and the automaton heavy with no figure for it.

### 3.5 Matter by kind

- **A new table, `kind_materials: Table<(u8, Tissue), Material>`**, seeded
  by `arms::seed` from the kind rows: only where a kind differs from the
  human (orc skin and muscle, the automaton's frame, works and core). The
  existing `materials` table stays the human's, untouched, as its seed
  test pins it.
- **The strike's closure takes the body**: `&dyn Fn(BodyId, Tissue) ->
  Material` (or one closure per `Group`, which is per body), the kind's
  row first, else `materials`. For a human, every blow is judged exactly
  as today.
- **Densities by kind**: `build::voxel_mg(tissue)` becomes
  `voxel_mg(kind, tissue)`, the human's figures unchanged.
- **Plates are armour, not tissue** (section 8.4).

### 3.6 What keeps a body alive: vitals

- **A new table, `vitals: Table<(BodyId, Tissue), i64>`**, written at spawn
  by `bodies::fill_body` for Brain and Heart: what the body owes of each,
  `−alive_pm × spawn count`, exactly what `declare_caps` now works out
  from `baseline` and the constants. `organ_ok` sums `vitals` with what is
  kept, as it sums the owed count today.
- **0 means not vital.** A kind whose heart does not matter (the undead,
  the automaton) or that has none (the skeleton) gets a Heart row of 0: its
  condition always holds. So every body still has three ALIVE conditions,
  and `caps::conditions_of` does not change.
- For a human the views give the same rows, bit for bit, so no pinned
  strike or caps test moves.
- **(call)** This lifts the comment's "a view cannot read a body's
  profile": the view does not read it; the spawn writes what the kind
  says, as rows the view already knows how to sum.
- `brain_sound` and `brain_half` stay as they are: the Brain slot is the
  core in the skeleton and the automaton, so crushing the core ends them
  as crushing the brain ends a man.
- **Cut in two** (`record_deaths`, Halved) is written only for a kind whose
  row says it ends it. An undead or skeleton cut through the hips loses
  its legs and crawls on (owner, answer 4).

### 3.7 The signal by kind

- `strike::signal_of(cells)` becomes `signal_of(cells, conducts)`: the
  tissue the signal floods through, besides the source. Nerve for every
  kind but the skeleton; Bone for it.
- **The source is the Brain slot**, as today: the brain, or the core.
- **A part has signal** when one of its conducting voxels was reached; a
  part with none at spawn takes its rig parent's (today's `PARTS[p].nerve`
  rule, read from the body's own fill instead of the constant, so the
  skeleton's fingers and feet carry their own bone).
- `write_signal` and `part_works` are unchanged: no signal, the part
  stops.

### 3.8 What the page is told

- **A `kind` frame (new)**: `<body> <kind> <form>` for the player, the
  clone and each corpse, on connect and on change. The `blood` frame keeps
  its undead field (now "does not bleed out", from the kind), so
  `Stage.depth` reads as before.
- **`creature.js` (new, in `page.rs` FILES)**: the page's kind rows: the
  palette per slot (human first, unchanged), the fluid's colour and look,
  the slot names, the flags the mind reads (section 10).
- **`Voxels.exposed` takes the body's palette.** Today `Voxels.COLORS` is
  one list; the human's palette is that list exactly (the pinned looks in
  `bruise.test.mjs` hold).

### 3.9 Stored, format and schema

- Row type changes: `Profile` (kind, form); new tables `kind_materials`
  and `vitals` (slices 1 and 2); the automaton's in slice 4 (a suit index,
  a break level, a strap with a target, an oil mark on paint).
- **No floats stored.** Kinds and forms are bytes; the sculpt's numbers
  are consts in f64 computed at spawn, as today's `Shape` is; nothing new
  is stored as a float.
- **Format bumps, one per slice that changes a row**: `FORMAT_VERSION` 74
  → 75 (slice 1), then 76, 77 as slices 2 and 4 need (**guess**: slice 3
  is data only); `SCHEMA_VERSION` 22 → 23 and on in step. Each bump moves
  the stored arena aside.

## 4. The female body

### 4.1 Today

- `sculpt::trunk`, `arm`, `leg`, `neck` build the body from ellipsoids and
  capsules, grown by `Shape::grow` and `grow3`. Joints are consts
  (`SHOULDER` [196, 1390, 0], `HIP` [90, 908, 0], `WAIST`, `PELVIS`) and
  never move: `anatomy::BODY_PIVOTS` and the page's rig are snapped from
  them, and every swing path hangs on them.
- The chooser (`chooser.js`) stands the six named builds in a row (the
  `lineup` frame and six voxel frames, `wire::lineup`), then a suit step.
  `choose <name>` (`build::choose`) remakes the player in that build,
  dresses it and marks the life in progress.

### 4.2 The sculpt

- **`Shape` gains `form`** (male, female: a byte, not a float). The female
  form changes the flesh, never a joint: same rig, same pivots, same
  height. **(call)** This keeps every swing of hers on the same keys and
  paths as the male's, and every armour piece on the same parts.
- **The changes (all guesses, in mm, for the builder to fit by eye and by
  test):**
  - **Hips:** the pelvis ellipsoid's width 156 → 176, its depth 104 →
    110; the glutes' centre out 64 → 72 and radii [84, 100, 76] → [96,
    106, 86]; the thighs' top radius 86 → 92, tapering to the same knee.
  - **Waist:** the abdomen's width 128 → 110, so the waist curves in
    between chest and hips.
  - **Chest and shoulders:** the chest's width 150 → 140; the girdle
    50/40 → 44/36, the trapezius 32/28 → 26/22, the deltoid 64 → 56 (each
    growing as before with the muscle figure).
  - **Breasts:** an ellipsoid each side at [62, 1282, 92], radii [56, 54,
    46], joined to the chest with a smooth union of 24, over the pectoral
    and inside the arm's swing. Fat under skin, as a breast is.
  - **Neck and arms:** the neck 64/54 → 56/48; the upper arm's and
    forearm's radii × 0.92 (above `ARM_LEAST` 0.88, so the bone and nerve
    still pass buried).
  - **Fat lies where it gathers on a woman:** each unit of the fat figure
    lays more on the hips, glutes and thighs (`wf` 0.8 → 1.0) and on the
    breasts (`wf` 0.6), less on the belly (`wf` 1.0 → 0.7).
  - The head, hands and feet as they are (**guess**: a softer jaw and brow
    later, side list).
- **Tests that hold for every build hold for her** (bone and nerve
  buried, every organ inside, the arms' hands clear of the hips by a
  voxel in the rest pose, the thighs apart below `CROTCH`).

### 4.3 Organs

- **(guess)** The same organs in the same places: brain, heart, lungs,
  gut, liver, spleen, the arteries and the nerves, as the joints do not
  move. The rib shell is laid around heart and lungs as for the male, so
  her ribs are his. No organs of her own in this project.

### 4.4 Builds, weight and the fight

- **The six named builds apply to her** as to the male: frame, muscle and
  fat shape her sculpt the same way (by the same `grow` weights, with the
  female's own). The figures are the figures: **(call)** "it follows the
  same rules as any human body", so a muscled woman pushes as a muscled
  man does.
- **Her weight is her voxels'.** She is a little lighter at the same
  figures (narrower shoulders and waist, more fat at the hips and
  breasts). Through `build::share_g`, a thrust's body share follows. Her
  density follows too: a little more fat floats a little better.
- **Growth and regrowth keep the form**: `growth::reform` and
  `build::set_body` remake a body by its make, not only its build.

### 4.5 Armour and suits

- **Fit is free when it is made for her.** `armour::build(fills, suit)`
  lays cloth and mail in place of her skin and plate as a shell outside
  it, from her own fills, so every suit worn or hung on her stand
  (`armour::fresh`) is shaped to her: the breastplate over her chest, the
  fauld over her hips. The pieces are chosen by part and row
  (`armour::piece_of`) on the same rig, so they fall where they fall on
  the male.
- **A loose piece keeps the shape it was made for** (`strap.rs`: "It keeps
  its voxels (made for the body it was first made for, damage and all)").
  That already lets a herculean's cuirass hang loose on an emaciated body.
  Across forms it can do worse: a male cuirass on her puts her breast
  voxels inside its plate.
- **A fit test for `wear` (guess):** a piece fits when, placed on the
  wearer, none of its voxels takes the place of one of the wearer's own.
  Too big is allowed (it hangs loose); too small is refused, in felt
  words: "It doesn't fit." One check, at the wear line, over the piece's
  cells and the wearer's fill. It serves the orc's armour and the
  automaton's plates the same way.

### 4.6 The chooser

- **Two rows of six.** ↑/↓ (or W/S) moves between the men and the women;
  ←/→, A/D and 1–6 move and pick within the row, as now. The row shown
  first is the one last chosen (kept while the page lives, as the suit
  is). The hint line names the new keys.
- The `lineup` frame lists twelve bodies, indices 0–5 the male builds and
  6–11 the female, each with its voxel frame (`wire::lineup`).
- **`choose <name> [female]`**: the player made in that build and form,
  dressed for it. The suit step is unchanged.
- TAB's stats in words start with the form: "a woman, middling of frame,
  lean, strong". (**guess**)

### 4.7 In the draw

- A new opponent of kind human (or undead) is a woman `spawn.female_pm`
  of the time (**guess** 500), from the spawn's own draw (section 9). Her
  build is rolled as any opponent's.

## 5. The orc

### 5.1 Today

- Only the human body exists. `build::roll` draws each figure over its
  whole range; `Profile::grit` is rolled between `pain.grit_min_pm` and
  `pain.grit_top_pm` (`bandage::roll_clotting`, in
  `respawn::spawn_suited`).
- Skin is `material(20, 40, 15, 50, 100)` and muscle `material(35, 60,
  30, 70, 250)` (`arms::MATERIALS`); muscle weighs 1060 kg/m³
  (`build::voxel_mg`).

### 5.2 The orc's numbers (all guesses)

- **Build:** drawn from the muscled, herculean and pudgy named builds,
  one of the three by the draw, each figure then moved by up to ±10 % of
  itself (held to the ranges). So an orc is always big, in one of three
  ways.
- **Tougher skin (a hide):** shear yield and fail × 1.6, impact × 1.5,
  absorb as skin: `material(32, 64, 22, 75, 100)`. A light cut that opens
  a man's skin may only mark an orc's.
- **Denser muscle:** muscle and artery at 1150 kg/m³ (from 1060), and
  `material(40, 68, 34, 78, 250)`: it weighs more, sinks more, and takes a
  little more to cut through.
- **More grit:** rolled between `orc.grit_min_pm` 1300 and
  `orc.grit_max_pm` 2000 (the human's are the `pain.grit_*` knobs).
- **Colour:** skin olive green [112, 140, 78], its scar paler [150, 168,
  120], bruises as a man's mixed toward the green; blood red, as a living
  body's.
- **Otherwise a living body like the human** (owner): blood, pain, breath,
  organs and every death, the same.

### 5.3 What it does in a fight

- Nothing new in its mind (owner, answer 10). It is drawn big and hard to
  cut; it fights as the clone does.
- Its strength is its build's: a herculean orc may draw a great weapon in
  one hand (`respawn::random_loadout_for`, by its push).

## 6. The undead

### 6.1 Today

- The undead switch already gives most of it: `blood::settle` drains but
  never faints or kills an undead body; `blood::knock_out` skips it;
  `pain::take` gives it no pain and no surge, so the server never flinches
  it; `organs.rs` never makes it retch or suffocate; `water.rs` never
  drowns it; `fire.rs` never chokes it.
- It still dies of heart loss (the views, 3.1), and of being cut in two
  (`record_deaths`, Halved).
- Crawling exists (project 11): `Down.able` lets a body crawl on an arm or
  a leg, at `crawl.speed_mm_s`.

### 6.2 What changes

- **The kind replaces the switch** (3.2): the same flags, read from the
  kind row.
- **Its death rule** (owner): it ends only when the brain is destroyed or
  the head comes off.
  - The brain: its vitals row for Brain is the human's; `brain_sound`
    as it is. A crushed skull ends it as it ends a man.
  - The head: a head off takes the brain to a loose piece, so ALIVE goes,
    and `record_deaths` writes Head as today.
  - The heart: a Heart row of 0 (3.6). It bleeds dark from a heart wound
    and fights on.
  - Cut in two: not an end. The upper half, with the head, is still a
    body with no legs: it lies and crawls.
  - A cut cord in the neck stops every part below it (no signal), but it
    neither suffocates nor dies: it lies there with its head turning.
    (**guess**: right by the owner's rule; a head that bites is the side
    list's "severed parts that stay alive".)
- **No bandages:** a new undead clone spawns with no rolls on its belt
  (`bandage::stock` with 0).
- **Dark blood, oozing (guess):** its wounds drain at `undead.ooze_pm`
  (300) of a man's, so they drip, never spurt (no wound of its pulses:
  its pump is dead). Its drops start dark (the page's tacky look, not the
  bright wet one) and dry to brown as blood does. Its pool still runs
  down; when it is empty it drips no more.
- **Looks (guess):** skin grey-green [150, 158, 132], darker in the
  hollows (the AO as it is); muscle a dull brown-red [110, 52, 48]; eyes
  milky [196, 196, 182]. No sore red near its cuts (dead flesh does not
  redden).
- **Build (guess):** rolled as a man's, its speed held to 800–950: it
  comes on, but not quickly.
- **Breath and wind (guess):** it does not breathe, so its wind is not
  spent: it never gasps or tires (the same `Wind` code, its costs taken
  as 0 by the kind's flag). Open question 1.
- **Fire:** it burns as flesh does (charred skin, fat and muscle weaken
  its parts), but feels nothing.

## 7. The skeleton

### 7.1 Today

- The bone in the sculpt (`sculpt::bone_of`): the skull a shell round the
  brain, the jaw and chin, the spine along `CORD`, collarbones, scapulae,
  ribs as "every other voxel row of a shell around heart and lungs, solid
  near the spine and sternum", the pelvis, the long bones, the hands' and
  feet's. Bone is `material(115, 130, 40, 80, 200)`: hard to cut, easy to
  crush.
- `sever::split_with` decides what a blow freed by a structural flood:
  intact bone holds; crushed bone does not (crushed muscle does).
- Senses (`senses.js`): a blind clone goes to the last noise and swings
  there (a light blow at chest height) when it heard one within reach in
  the last `NEAR_MS` or was struck; it never starts one else. The duel
  simulator's clone hears nothing.

### 7.2 Its body

- **Bone only** (3.4): the human's bone for its build's frame, plus its
  eyes. No skin, fat, muscle, nerve, organs or arteries.
- **The core:** an ellipsoid of Brain-slot voxels behind the ribs, at
  about [0, 1300, −10] with radii [46, 50, 40] (**guess**: the heart's
  place, a little back), touching the front of the spine so the signal
  can leave it. Drawn as a glow: a pale blue-white [150, 220, 255], unlit
  by the body's shading (as a scar is drawn without it).
- **The skull is empty**: no brain in it.
- **Its eyes** are lights in the sockets: the eye cells kept, glowing as
  the core does, each touching the skull so it stays with it when the head
  goes (an eye holds nothing and "stays with whatever it touches").
  (**guess**: the builder moves one a cell inward if it floats.)
- **Joints:** where the human's bone chain leaves a gap at a joint (the
  limb bones end in ellipsoids at the shoulder, elbow, hip and knee), the
  skeleton's step lays a bridge of bone, one voxel thick, so every bone is
  face-joined to the core at spawn. A test checks it for every build.
- **Weight:** its bone alone, at bone's 1850 kg/m³: about a sixth of a man
  (**guess**: 10 to 14 kg, the builder reports it). Its density sinks it.

### 7.3 What moves it, and what ends it

- **Signal through bone** (3.7): from the core over intact bone. A limb
  whose bone path to the core is broken has no signal and stops.
- **A limb knocked loose drops.** With only bone, the structural flood is
  the bone path: a mace that crushes the elbow's bone frees the forearm as
  a piece (crushed bone does not hold), and it falls. A sword's edge on
  the same elbow is stopped by bone's shear and marks it. So maces beat
  swords by the rules that exist (owner, answer 5).
- **The core is its only vital** (Brain row as for a brain, Heart row 0).
  A thrust between the ribs (they are every other row: a point can pass)
  or a blow through the broken ribcage that destroys enough of it ends it.
  A mace that crushes the core past `BRAIN_SOUND_PM` ends it too.
- **Beheaded, it fights on.** The head goes as a piece (its eyes with it),
  the core is in the chest, so ALIVE holds. It is blind: the senses'
  blind rule turns it to sounds and swings at them (section 10).
- **Cut in two at the spine**: the half with the core fights on; the other
  falls, as any limb without a path does.
- **No fluid:** no `blood` row, so `blood::settle` leaves it alone;
  wounds carry no drain and throw no drops. No pain, breath or knock-out.
- **Build (guess):** frame rolled as a man's; muscle 1000 for its push
  ("magic stands in for strength"), whatever its voxels; fat 0; endurance
  any (it does not tire, as the undead); speed rolled. Light, so a blow's
  push and a fall throw it far (the force model already weighs it).
- **Fire:** nothing on it burns. Water: it sinks and walks the bottom; it
  does not drown.

## 8. The automaton

### 8.1 Today

- **Worn armour** (`armour.rs`): suits 1–4 (cloth, mail, light plate,
  heavy plate), sixteen pieces, each an item in `Place::Armour`, built per
  body from its fills: plate a shell outside the skin, with gaps at the
  armpits, inner elbows and knee backs. Its voxels are steel matter: a
  blade stops on it (shear 400), a blunt blow pushes a face in
  (`damage.rs`, `items::PUSHED`) and spreads the rest to what is under
  (`spread_pm` 850).
- **Taking armour off** (`strap.rs`): `strip`, timed `armour.strap_ms`,
  the piece left loose at the body's feet (`shed`). The clone strips its
  heaviest plate in deep water (`hazard.js` water branch, `Doll.heaviest`).
- **Breaks** (`breaks.rs`): per limb segment, `PARTLY` 1, `FULLY` 2; a
  level 2 stops the part (`part_works`' break gate is `level < 2`), and
  the page hangs it on pendulum bones.
- **Fire** (`fire.rs`): `BodyFire { aflame, metal, oiled_ms, soaked_ms,
  lying_ms }`: worn metal heats and burns what is under it; a body
  splashed with oil catches at once. Oil on a block is `FireRow.oil_ml`.
- **Woozy** (`stage.js`): below `bleed.woozy_pm` a body walks slower and
  cannot run or dash.

### 8.2 Its body

- **The human fill for its build, without skin or fat** (3.4). The slots
  renamed (3.3): a frame (Bone), its works (Muscle), its linkage (Nerve)
  carrying the core's drive down the cord and the limbs, the core (Brain,
  in the head), the pump (Heart), the oil tank (Lung), oil lines
  (Artery), the gear train (Gut), lenses (eyes).
- **Matter and weight (guesses):** frame `material(300, 450, 200, 380,
  60)` at 4000 kg/m³ (iron tubes); works `material(90, 140, 70, 120, 150)`
  at 2500 (gears, springs, cable, air); core `material(80, 120, 60, 110,
  100)`; linkage, pump, tank, lines and lenses as works. About twice a
  man's weight with its plates (**guess** 150 kg; the builder reports it).
- **Build (guess):** frame 1100, muscle 2000 (its works drive like a
  muscled man's arms), fat 0, endurance any (it tires by its oil, not its
  wind), speed 900.
- **Colours (guess):** frame dark iron [78, 80, 88], works brass [160,
  128, 70], core brass with a warm glow [230, 170, 70], oil near black
  [22, 20, 18] with a sheen.

### 8.3 Oil

- **Oil is its blood pool.** `blood::fill` gives it `auto.oil_ml` (**guess**
  4000 ml) whatever its weight. Wounds drain oil by the kind's slots: the
  lines (Artery) by their runs, the tank (Lung) heavily, the pump (Heart)
  as a heart wound does; frame and works a little (a cracked casing
  weeps). Oil does not clot (`clotting` 0) and takes no bandage.
- **It slows as it runs low (guess):** below `auto.slow_pm` (500) of full,
  its pace and its push fall in step with what is left (the page's woozy
  stage, by its oil: no run or dash; the server's push × its share, as
  `pain::fit_pm` scales a man's). No faint.
- **It seizes when dry:** at 0 it stops. A death of cause Bled, told as
  "seized" (section 11).
- **Leaked oil is oil on the place (guess):** the oil each settle drains
  goes onto the top it stands on (`FireRow.oil_ml` of that block, the
  server knows its stance). So it leaves a trail that burns. Its drops are
  drawn black, never drying (paint's look 3, "oil": the page's paint byte
  has room for a fourth look, and the server's paint level gains an oil
  bit so a reload keeps it black).

### 8.4 Plates

- **(call)** **Its plates are armour, its own suit**: suit 5, "works
  plate", built as light plate's one-layer shell from its own fills, of
  iron (shear 320), dark with brass rims. So dents, pushed faces, spread
  blows, heat, weight and density all come from the rules that exist.
- **Bolted on:** its own `strip` of them is refused ("Its plates are
  bolted on."), and the water rule does not shed them (it would not help:
  its frame sinks it anyway).
- **Knocked off (guess):** a blow that removes or pushes in more than
  `auto.knock_pm` (250) of one plate piece's voxels tears it off: the
  piece goes loose and is thrown by the blow's push (the ragdoll impulse
  rule, project 11). A mace takes plates off; a sword marks them.
- **Pried off (guess):** E held on an automaton within reach (a plate
  under the look) starts `pry <body> <target> <piece>` … `pry-done`: a
  strap with a target body, `auto.pry_ms` (3000), half that with a blade
  or dagger in a hand to lever with; refused with no working hand. A blow
  from the automaton ends it, as a blow ends a wrap. It is quickest on one
  that is down, jammed or seized. Open question 3.
- A loose works plate can be worn by anyone it fits (4.5).

### 8.5 Dents and jams

- **A jam is a break level (guess):** `breaks` gains `JAMMED` (3). A
  blunt blow that crushes frame at a joint (bone rows within a voxel of a
  rig joint: shoulder, elbow, wrist, hip, knee), or pushes in the plate
  over it (the cops at elbow and knee), jams the segment the joint turns.
  Level 3 stops the part, as level 2 does (the gate is `level < 2`).
- **A jammed limb locks; it does not hang.** The page holds the joint at
  the angle it had when the jam came, where a level 2 swings on its
  pendulum bones. A jammed elbow drops what that hand holds; a jammed knee
  puts it on one knee (kneeling, by the legs, as today).
- **Blades mostly glance off**: the plate's and the frame's shear do it,
  with no rule of their own.

### 8.6 Fire and water

- **Fire heats its metal** (`BodyFire.metal`, as plate on a man). Under
  the plate there is no skin to burn: its heat goes into its oil.
- **Its oil burns (guess):** while it has an open wound that drains, it
  counts as oiled (`oiled_ms` set each settle), so it catches from any
  flame. Aflame, each fire step burns `auto.burn_ul` of its oil from the
  pool, so a burning automaton runs down toward seizing. Water puts it
  out as it puts out any body.
- **It sinks like plate.** No breath, so no drowning: it walks the bottom
  at the slow wading pace and comes out where the bottom rises.

## 9. The spawn mix

### 9.1 Today

- The session's `Spawn` handler takes one draw, `seed = rolls.next_u64()`,
  and derives the build (`build::roll(seed ^ …)`), the loadout
  (`respawn::random_loadout_for`) and the suit (`armour::spawn_suit`) from
  it; the comment says why: "no second draw, so the strike rolls after it
  are as before". Clotting and grit are rolled from `now_ms`.

### 9.2 The mix

- **The kind and form are derived from the same draw** (`seed ^` a new
  constant), never a second `rolls.next_u64()`, so every later strike
  roll is as before.
- **Weights (guess), knobs:** `spawn.human` 50, `spawn.orc` 26,
  `spawn.undead` 8, `spawn.skeleton` 8, `spawn.automaton` 8; humans and
  the undead are women `spawn.female_pm` 500 of the time. So about a
  quarter men, a quarter women, a quarter orcs, and one in four something
  rarer. Open question 5.
- **The pin:** `spawn.pin` 0 draws from the mix; 1 man, 2 woman, 3 orc, 4
  undead, 5 skeleton, 6 automaton. In the tuning panel.
- **By kind:** the build as each kind's section says; the suit rolled for
  humans, orcs and the undead; none for the skeleton (**guess**: plate
  shaped round bare bone rattles; side list) and the automaton's own works
  plate for it; the belt's rolls only for kinds that take bandages; the
  loadout as now for every kind.
- The corpse keeps the dead clone's kind and form (3.2).
- **Tests that pin a respawn** set `spawn.pin` 1, so they see the man
  they saw before.

## 10. The clone's mind by kind

### 10.1 Today

- The stack in the browser: `mind.js` → `feet.js` (the measure, re-arm,
  evade, how hurt, helpless) → `cower.js` (flee, cower, plead) →
  `senses.js` → `blade.js` → `ward.js` → `pace.js` → `gear.js`; then
  `hazard.js` (danger and saving itself), `dress.js` (its stand), `mend.js`
  (wrapping wounds), `archer.js` and the thrower. Each layer has an off
  knob that gives the layer below exactly.
- `Mend.wants` wraps with a roll, a hand and a wound worth it. Feet's
  helpless mode leads into cower's flee, cower and plead. Hazard's water
  branch sheds plate; its fire branch rolls out of fire.

### 10.2 By kind (owner's calls, answer 10; the rest guesses)

The page's `creature.js` row gives each kind flags the layers read. Every
flag off is today's clone.

- **Undead:**
  - `fears` off: Feet never goes "evade" or "helpless" for hurt; Cower
    never flees, cowers or pleads. Disarmed with nothing to take, it comes
    on with its fists.
  - `bandages` off: Mend never wraps (and it has no rolls).
  - Legs gone: it crawls after you (Down's crawl, its goal the player),
    and swings the ground blow when it reaches you.
  - No flinch: the server sends none (no pain); nothing to change.
  - **(guess)** It does not save itself from fire (it feels nothing), nor
    from water (it cannot drown): Hazard's save steps are off for it; its
    map still costs spikes and drops.
- **Skeleton:**
  - `bandages` off.
  - Headless: blind by its caps (no eye), so `Senses` takes the blind
    rule: it turns to the last noise and swings there.
  - **(guess)** `fears` off as the undead's: a thing held up by magic does
    not plead. Water and fire as the undead's.
- **Automaton:**
  - `bandages` off; `fears` off (it does not flee, cower or plead).
  - It slows by its oil (8.3) and its jams (8.5): the same Feet, Pace and
    Clone code, read with its slower pace and the parts that work.
  - **(guess)** It walks out of fire (its oil burns), not to water (it
    sinks); in deep water it walks the bottom to the nearest way out, and
    never sheds.
  - **(guess)** It does not go to the armour stand (`dress.js` off): it
    has its own plates.
- **Orc and female:** as now.

## 11. The readout's words

### 11.1 Today

- `readout.js` makes your felt log, the clone's seen and heard log, and
  the after-fight report from the frames and the `harms` rows. Tissue
  words come from its `T` map ("into the brain", "opened the artery").
  `mortal.js` `Mortal.cause` gives the death screen its line.
- The felt log needs nothing new: the player is human (a woman feels as a
  man does).

### 11.2 The clone's seen log, by kind (guesses)

- **Orc, woman:** as a man's ("Your sword bites its right thigh.").
  **(guess)** Seen words for a woman say "her": "Your sword bites her right
  thigh." "She drops to a knee." Open question 4.
- **Undead:** "Dark blood oozes from its neck." (not "spurts"); "It does
  not stop." when a blow it took would have dropped a man; "Its legs come
  off. It drags itself after you."; "It keeps coming." when it goes on
  after losing a part.
- **Skeleton:** "Bone splinters in its left arm." (crushed); "Its left
  forearm falls away." (comes off); "Its skull flies off. It turns toward
  the sound."; "It gropes blindly." (a blind swing); "Its ribs give." (a
  rib row gone); "The light behind its ribs flickers." (the core reached,
  not destroyed).
- **Automaton:** "Your sword glances off its plate." (a blow that reached
  nothing); "Its plate dents."; "Its breastplate tears away."; "Oil spurts
  from its neck."; "It is leaking oil."; "Its left elbow locks." (a jam);
  "It slows." (below the slow line); "It grinds to a halt." (seized).
- Heard: "You hear bone clatter." (a skeleton's blow taken, a part
  falling), "You hear metal ring." (a blow on plates), "You hear grinding."
  (a jammed or dry automaton moving).

### 11.3 The after-fight report and how it ended

- **Tissue words per kind** from the slot names (3.3): "into the core",
  "crushed the frame", "into the works", "opened an oil line", "into the
  pump", "through the plate". So: "A blow to the left forearm by the mace:
  crushed the frame; the left elbow locked."
- **How it ended, by kind and cause:**
  - undead: Brain "Its skull was crushed."; Head "Its head came off."
  - skeleton: Brain (the core) "The light behind its ribs went out.";
    with nothing at all done to the core, never.
  - automaton: Brain (the core) "Its core was smashed."; Bled "Its oil
    ran out. It seized."
  - orc and woman: a man's words.
- **The death screen** names who killed you by kind: "Decapitated by the
  orc's axe", "Bled out from a cut to the left thigh by the skeleton's
  sword". (`Mortal.cause` takes the killer's kind.)

## 12. The duel simulator

### 12.1 Today

- `game/client/tools/duel-sim.mjs` runs the clone's whole stack headless
  against scripted players (still, turned away, walking away, strafing,
  circling, guarding, swinging, downed, at the racks), with builds and
  suits, `BOW_SCENARIOS`, `THROW_SCENARIOS`, `ARENA_SCENARIOS` and the
  hazards rows. "No noise: the clone hears nothing." Down states are its
  stand-ins (project 11).

### 12.2 The creature rows (`CREATURE_SCENARIOS`, `DUEL_SIM_KIND=1`)

Each a kind's flags and stand-ins on the existing scripted players. Every
existing row is run with kind human and must not move.

- **`orc`, `woman`:** the still, strafe and circle players against an
  orc (each of its three builds) and a woman (default build): blows a
  minute and landing near the man's.
- **`undeadlegs`:** an undead with no legs on the floor, the player still
  at 3 m, then backing off: it crawls to reach and swings the ground blow;
  how long until its first landing; never a flee, cower or plead.
- **`undeadhurt`:** an undead with both hands gone and no weapon to take:
  it comes on regardless (no "helpless").
- **`headless`:** a skeleton with no head against a player who steps and
  swings (the sim's player now makes noise for these rows: steps and
  swings at the page's reaches): how often it turns to the noise and
  swings, how many land; a still, silent player is not found.
- **`skeletonpush`:** a skeleton's weight against the player's shove and
  blows' push: how far it is thrown (the sim's push stand-in).
- **`oil`:** an automaton whose oil runs from full to dry over 40 s: its
  pace and blows a minute by tenths of oil; it never wraps or flees; it
  stops at dry.
- **`jam`:** an automaton with its right elbow jammed (it drops its
  sword, re-arms left or fights with the left hand) and one with a knee
  jammed (on one knee).
- **`sink`:** an automaton dropped in the cistern: it walks the bottom
  out and never sheds (the hazards row `cisternplate` beside it).

## 13. Seams for mobs

The mobs project will need several bodies at once. This project does not
lift these, and must not deepen them. Each kind lookup takes a body id
(3.2), so mobs can be any kind.

1. **Body ids.** `bodies::PLAYER` 1 and `CLONE` 2; `schema::FIRST_PIECE`
   1000, with ids under it "only ever the two spawned bodies". On the
   page, `main.js` has `PLAYER = 1, CLONE = 2` and one set of held-item ids
   per body (`SWORD` 100, `CLONE_SWORD` 101, … 107); `clone.js`,
   `dress.js`, `gear.js` and `respawn.js` each have `CLONE = 2`.
2. **The wire names "body 1 or 2"**: 20 places in `wire.rs` (`fighter`
   and the lines' own checks: stone, suit, don, obsidian, figures, grow,
   undead, put, swap and the rest), more in the other modules' refusals.
3. **One live enemy.** `respawn.rs`: "There is only ever one live enemy,
   the clone (body 2)"; `spawn_suited` remakes body 2; `enemy_count`
   counts the clone's corpses, and a strike's ` e <n>` tail refuses a blow
   sent at the dead by that one count. Mobs need a life count per body.
4. **Harms and the report.** "Only the two fighters keep rows"; the
   player's rows are cleared at each spawn; the report has two columns,
   and the page has two logs (yours, the clone's).
5. **The mind sees one other.** `Bout.view` gives one opponent; `Senses`
   tracks one player; every layer aims at the player. Mobs and the
   duelist meeting need a mind that picks among bodies.
6. **Pulses and frames by pair.** `blood::pulse(&db, &[PLAYER, CLONE])`
   in `session.rs`; the `float` frame for the player and the clone; the
   stored stance for the clone only; tests that loop `for body in
   [PLAYER, CLONE]`.
7. **Per-body rigs of furniture:** the clone's own rack and stand are
   copies of the player's.
8. **The spawn knobs are global** (`spawn.pin`, the weights, the female
   share): fine for the duelist; mobs will draw from their home area's own
   list.

## 14. Constraints

- **One rule for both bodies, and for every kind.** The clone uses the
  player's swing, contact and strike code whatever its kind; a kind
  changes matter, rows and flags, never the code path a blow takes. A
  capability the player has (prying a plate), the clone has by the same
  lines.
- **No swing pin moves for the human fighter.** Every kind keeps the
  human's rig, joints and pivots, so `swing-keys.mjs check` stays
  byte-identical, the woman's swings included. The default make is
  today's body voxel for voxel; its materials, densities, vitals and
  signal are today's, so no pinned strike fixture moves. No fixture is
  re-recorded without the owner's word.
- **No health bars**, no numbers or bars for any body: the oil, the core
  and the jams are seen and told in words only.
- **The server is the authority** for kinds, damage, vitals, oil, jams,
  plates and prying. One transaction per strike or line. No floats stored.
- **New numbers are tuning knobs** (`spawn.*`, `orc.*`, `undead.*`,
  `auto.*`) **or data rows** (the kind rows, `kind_materials`, the works
  plate suit).
- **Keys:** none new. E pries (it already takes, pulls, lights and uses);
  ↑/↓ and W/S in the chooser only. Free after this project: I, U and the
  digits.
- New client files (`creature.js`) are added to `game/src/page.rs`
  `FILES`. `main.js` is loaded by no test: after changing it, the client
  suite and a page load.
- Builders run focused tests; the full suites once, before a merge.

## 15. Done means

On the try-out copy, the owner:

- after slice 1: picks a woman in the chooser (↑ then a build), fights in
  plate shaped to her, and meets women and orcs among the new opponents;
  finds an orc's skin turning a light cut that would open a man's;
- kills an undead only through the skull or by the head, after taking its
  legs and watching it crawl after them, dark blood oozing;
- knocks a skeleton's forearm off with the mace where the sword only
  marked it, takes its head and watches it turn to his footsteps and
  swing, and ends it with a dagger between the ribs;
- knocks a plate off an automaton with the mace, jams its elbow so its
  sword drops, watches it slow as its oil runs out, lights its oil trail
  with a torch, and pries a plate off it while it is down;
- pins each kind in the panel and sees it come in next;
- reads the clone's log and the report in each kind's words.

## 16. Build

On the branch `creatures`. Two playtests (owner, answer 11). Each slice is
committed and tested in order, so a problem is found where it starts.

1. **The woman and the orc.** The make (`Profile` kind and form;
   `fills_for` by make; the readers of spawn fills by make); the female
   sculpt; the chooser's two rows and `choose … female`; `kind_materials`
   and densities by kind; the orc's rows, build, grit and colour; the
   `kind` frame and `creature.js` palettes; the draw for man, woman and
   orc (the rarer kinds wait for slice 5); seen words for "her"; format 75,
   schema 23.
   - **1a, the woman, goes out first** with `flop bog deploy` (and 8095)
     as soon as she can be chosen and drawn. **1b, the orc**, follows.
     The owner plays both before slice 2.
2. **The undead.** `vitals` (format and schema bump), the kind flags in
   place of the switch, its death rule and Halved by kind, no belt, the
   oozing dark blood and its looks; the panel's kind pin per body.
3. **The skeleton.** Its fill step (bone, the core, the eye lights, the
   joint bridges), signal through bone, no pool; its looks.
4. **The automaton.** Its fill step and matter; oil (pool, slowing,
   seizing, oil on the place, its paint look); the works plate (suit 5,
   bolted, knocked off, pried: the `pry` lines); jams (`breaks` level 3
   and the page's lock); fire on its oil; sinking.
5. **The spawn mix and the mind by kind.** The weights and the pin; the
   suits and belts by kind; the flags in Feet, Cower, Mend, Hazard and
   Dress; the senses' noise for the sim; the creature rows of the duel
   simulator; the readout's words by kind and the death screen's killer.

Slices 2 to 5 go in one go and are played as a whole at the end.

## 17. Side list (set aside here)

- **Severed parts that stay alive** (owner): an undead hand that keeps
  gripping, a head that bites.
- **Mobs** are the next project (answer 3), not the side list.
- Beasts that are not humanoid; giants, children and any body with its own
  rig, height or pivots (a shorter woman needs that too).
- Women among orcs, skeletons and automatons; a woman's softer jaw and
  brow; an orc's face (heavy brow, tusks).
- A dead skeleton that falls apart at every joint; one that pulls itself
  back together.
- An undead that rises again; one rotted at spawn (old wounds, missing
  flesh); an undead or skeleton that fears fire.
- Rust in water; an automaton repaired or wound up; an oil slick on water
  that floats and burns; blue or white fluid for other machines.
- Armour refitted to a new wearer (a smith); plate made for a skeleton.
- Slimes, caustic blood, dragons (the blood design's notes).
- The player as a creature.

## 18. Open questions for the owner

1. The undead, the skeleton and the automaton don't breathe. Should they
   also never tire? This design guesses yes for the undead and the
   skeleton; the automaton runs down by its oil instead.
2. The woman keeps the man's joints and height, so every swing is the
   same. Fine, or should she be a little shorter, at the cost of a rig of
   her own?
3. Prying a plate: E held on an automaton within reach, quicker with a
   blade. Right, or only when it is down?
4. Should the clone's log say "she" and "her" for a woman?
5. The mix: half human (half of them women), a quarter orcs, and the
   undead, skeleton and automaton about one in twelve each. Right?

## What was built: slice 1a (the woman)

Branch `creatures`. Where this and the sections above differ, this wins.

### The make

- `schema::Profile` gained `kind: u8` and `form: u8` (0, 0: a male human,
  no row as before). `FORMAT_VERSION` 75, `SCHEMA_VERSION` 23 (bumped in
  step though no view changed).
- **(call)** `build::Build` carries `kind` and `form` too, with the profile
  as their store: `build::of` reads them, `write_make` writes them only
  when they differ, `shape_key()` is `[kind, form, frame, muscle, fat]`.
  So `choose`, `set_body` (it keeps the make, only the figures change),
  `growth`, `bodies::write_body` and the corpse (`respawn::lay_corpse`
  copies the profile row) all keep the form without new plumbing.
  `undead` stays its own field for now; it moves into `kind` in a later
  slice.
- `creature.rs` (new): `HUMAN`, `draw(r, seed)` and `drawn(r, seed,
  build)`. The form comes from the spawn's one draw (`seed ^` its own
  constant), never a second roll. Knobs: `spawn.female_pm` (500000, so
  500 per mille) and `spawn.pin` (0 the mix, 1000 a man, 2000 a woman:
  stored in thousandths like every knob). KNOBS 409 → 411. The other
  kinds' weights are not added yet.
- The page learns each body's form from a new `kind` frame
  (`kind\n<body> <kind> <form>\n`, only bodies with a non-0/0 profile).

### The sculpt (`sculpt.rs`, the `FEMALE_*` consts)

The man's literals are untouched (`the_default_build_is_todays_body`
holds); the woman's numbers sit beside them through `by_form`.

- Chest x 140; girdle 44/36; trapezius 26/22; deltoid 56/54; abdomen x
  110; neck 56/48; arms × 0.92 (floored at `ARM_LEAST`).
- **(call)** Hips as fixed adds on the man's grown radii, not new radii:
  pelvis + [28, 0, 6], glutes 10 further out and + [12, 6, 10], thigh top
  + 6 (taper to the man's knee). Fat lays on hips, glutes and thighs at
  `wf` 1.0, the belly at 0.7.
- **(call)** Breasts moved and enlarged from the guess (at [62, 1282, 92]
  r [56, 54, 46] they did not show past the pectoral): at [64, 1272, 106],
  r [60, 62, 56], fat `wf` 0.6, smooth union 24. Their voxels below the
  skin are Fat (`sculpt::breast`, read in `voxels::tissue_at`).
- **(call)** Her extra flesh is clipped out of the arm's column (|x| ≥ 190
  mm, y < 1000 mm): there she is no wider than the man of her build, so
  her hands hang as clear of her hips as his do.
- **(call) She is heavier, not lighter:** the default woman is 8693
  voxels, 77.4 kg; the default man 8614, 76.7 kg. The hips and breasts
  outweigh the narrower shoulders and arms. Left so; trim the hips if
  she should weigh less.
- Tests (`voxels::women`): every woman is whole per part, skin outside,
  mirrored, no pits; nerve, bone and organs whole; hands clear and thighs
  apart. **(call)** The hand-clearance and piece-count tests compare her
  with the man of the same build, not with zero: the herculean and pudgy
  men already have hip and calf flesh labelled hand or fingers (`part_at`
  gives |x| ≥ 196 below the armpit to the arm). That quirk is the man's
  and was not touched.

### Armour fit

- `strap::fits(r, body, item)`, checked in `wearable`: placed on the
  wearer by `armour::origins()`, **(call)** a cloth or mail voxel may lie
  only on the wearer's Skin (it is flush, in place of the skin); a plate
  voxel may lie on nothing of the wearer. A piece with no stored voxels
  fits. Refused with "the <item> doesn't fit body <n>"; the doll says
  "It doesn't fit." A man's light-plate cuirass and his cloth are refused
  on the default woman; her own go back on; his go back on him.
- Suits made for her (the chooser's, the spawn's, her stand's) are cut
  from her fills, so plate is shaped to her.

### The chooser and the words

- **(call)** One row at a time, titled "Choose a body: the men" / "the
  women"; ↑/↓ or W/S switch rows (no new letter keys); the row stays
  while the page lives. Columns are scaled over all twelve bodies. The
  `lineup` reply lists six men then six women (13 lines; a woman's line
  ends `female`).
- `choose <name> [female]`.
- TAB's words start "A woman, ..." for a woman only (a man's are as
  before).
- The seen and heard logs say she, her, herself for a woman clone
  (`Readout.seen(ev, form)`, `heard(ev, behind, form)`); **(call)** the
  report's column is titled "The clone, a woman". This answers open
  question 4 with yes, for the owner to overrule.

### Not done in 1a

- The orc and the other kinds, their weights and flags; `undead` folded
  into `kind`.
- A rig, height or face of her own (side list).
- The duel simulator does not draw women yet; its rows are the man's.
- Of the tests that respawn, only the socket test
  `a_spawn_brings_a_new_clone_after_a_kill` pins `spawn.pin` 1000 (a
  woman's fills are new and slow to build in a debug test, past its read
  timeout). The others pass with the mix (none asserts on the new
  opponent's flesh).
- The socket tests' connect sequence reads the new `kind` frame (before
  `blood`) and 411 tuning lines.

### Seams for 1b to 5

- `Profile.kind`, `Build.kind` and `shape_key`'s first slot are ready for
  the orc; `sculpt::Shape` takes a kind the same way it takes `form`.
- `creature::draw` is where the kind weights go; `spawn.pin`'s values
  above 2000 are free for the other kinds.
- `strap::fits` is the one fit check for orc armour and automaton plates.
- `Readout.formed` is where an orc's or a thing's pronouns go.

## What was built: slice 1b (the orc)

Branch `creatures`. Where this and the sections above differ, this wins.

### The kind rows (`creature.rs`)

- **`KindRow`** per kind: `kind`, `name`, `fill` (the kind whose sculpt
  it shares), `forms` (whether it is drawn male or female), `builds` (the
  named builds it is drawn from; empty is the whole range), `grit` (the
  two knobs its grit is rolled between), `materials` (its own rows over
  `arms::MATERIALS`) and `densities` (its own kg/m³ per tissue over
  `build::voxel_mg`). `ROWS` holds the human and the orc; `row(kind)`
  falls back to the human's. Kinds 2 to 4 (undead, skeleton, automaton)
  are named constants with no row yet.
- **The orc's row:** fill human (a man's sculpt), no forms, builds
  muscled, herculean, pudgy; grit `orc.grit_min_pm` to `orc.grit_max_pm`;
  skin `material(32, 64, 22, 75, 100)`, muscle and artery `material(40,
  68, 34, 78, 250)`; muscle and artery at 1150 kg/m³. Bone and the rest
  are a man's.
- **The draw:** `kind_of(seed, pin, weights)` picks the kind from the
  spawn's one seed (its own xor constant, no second roll), by the
  `WEIGHTS` knobs; then `form_of` (unchanged results) only for a kind
  with forms; then `figures_of` picks one of the kind's builds and moves
  each figure by up to ± `<name>.spread_pm` of itself (held to the
  ranges). A human's draw is as before.
- **Knobs** (KNOBS 411 → 416): `spawn.human` 50000, `spawn.orc` 26000 (so
  50 and 26 per the design; about two humans to one orc while the other
  kinds wait); `orc.grit_min_pm` 1300000, `orc.grit_max_pm` 2000000,
  `orc.spread_pm` 100000. `spawn.pin` now goes to 3000: 3000 pins an orc.
- **Matter in the store:** a new table `kind_materials: (kind, Tissue) →
  Material`, seeded from the rows (the orc's three). `FORMAT_VERSION` 76,
  `SCHEMA_VERSION` 24.

### The strike and the weight

- `strike::resolve_halted` takes the material as `(body, tissue)`; the
  live strike looks up each placed body's kind once and reads
  `kind_materials` for a non-human body, `materials` otherwise. A man
  struck is judged exactly as before.
- **(call)** A piece cut from a non-human body is written with a profile
  holding only its kind, so the piece keeps its matter and colour. A
  man's piece still has no profile row.
- Weight: `build::kind_voxel_mg`, `kind_weight_g`; the body's, the
  build's and the spawn's weights read the kind. Man against orc, in g:
  default 76705 / 78469, muscled 79102 / 81041, herculean 148808 /
  155093, pudgy 108345 / 109619.
- Strike tests: on the same limb, as the force rises, a light sword takes
  0 voxels off an orc where it takes 2 off a man (300 ‰), 2 against 4
  (450 ‰); through the whole strike with `strike.cut_cost` 120/200/300/
  450, a man loses 7/6/5/3 and an orc 6/4/3/2.
- **(call)** `Build::shape_key()` puts the kind's `fill` in its first
  slot, so an orc shares a man's voxel fills, suits and spawn rows (no
  new sculpt, no new build time).
- Grit: `respawn` rolls it between the kind's two knobs.

### The page

- `creature.js` (new, in `page.rs` FILES after `voxels.js`):
  `Creature.row(kind)` with `name`, `a` ("an orc"), `hide`, `skin`,
  `eyes`, `scar`; `palette(kind, base)` (null for a human: drawn as
  before) and `scar(kind)`. `Voxels.exposed` takes the palette and scar
  colour from the look.
- The orc: skin [112, 140, 78], scar [150, 168, 120]; **(call)** its eyes
  [70, 84, 46], its skin shaded darker as a man's eyes are his. Blood and
  bruises as a man's (the bruise mixes from the green). Its corpse stays
  green.
- **(call)** The seen log says "You face an orc." once a life, the first
  time a non-human clone is in sight (not for a man or a woman). Every
  other seen line is a man's ("it", "its").
- **(call)** The report: the clone's column is titled "The clone, an orc",
  and a wound that reached only the skin says "into the hide" where a
  man's says "skin deep".

### The duel simulator

- `DUEL_SIM_KIND=1 node game/client/tools/duel-sim.mjs 40 8` adds the
  creature rows: the still, across and circling players against an orc
  of each build, beside a man. The live contacts count how many landed
  blows hurt the orc and how many would have hurt a man (the hide's
  numbers; the sim does not model muscle or weight by kind). Against the
  across player: man 224 of 232 hurt; muscled orc 190 of 217 (208 would
  hurt a man); herculean 210 of 228 (225); pudgy 201 of 225 (221). The
  orc's blows per minute and reach are its build's: the pudgy orc circling
  lands 1.5 a minute, as a pudgy man does (2.1). Without
  `DUEL_SIM_KIND` the sim's rows are as before.

### The woman's back (a 1a fix, its own commit)

- **(call)** Her lats had the man's place and size on her narrower
  trunk and stood out as two ovals. Hers are now `FEMALE_LAT_AT` [98,
  1240, -30], `FEMALE_LAT_R` [40, 100, 56], blended at 48 (the man's 30).
  The man is unchanged. The default woman is now 8579 voxels, 76.5 kg
  (was 8693, 77.4); still a little lighter than the man's 76.7 kg. No
  format change: a stored woman keeps her old back until she is chosen
  again.

### Not done in 1b

- The orc is the opponent only; it is not in the chooser.
- An orc's own suit: it wears a man's (it is a man's shape).
- The death screen does not name the killer's kind.
- The sim models only the hide, not the muscle's matter or the weight.
- "You face an orc." was checked by unit test only; in the page check
  the orc stayed out of sight behind a wall while it was alive.
- Women, orcs and the rest in the sim's main table.

### Seams for 2 to 5

- A new kind is a `KindRow` (its fill, forms, builds, grit knobs,
  materials, densities), a `WEIGHTS` entry with its `spawn.<kind>` knob,
  and a `spawn.pin` value (4000 undead, 5000 skeleton, 6000 automaton).
  The skeleton and the automaton will need their own `fill` (a sculpt of
  their own) and so their own `shape_key` slot.
- `kind_materials` and `kind_voxel_mg` take any kind's rows.
- On the page, `Creature.row` is where each kind's colours, `a` words and
  flags go; `Voxels.exposed` already reads a palette per body.
- `undead` still stands apart from `kind`.

## What was built: slice 2 (the undead)

Branch `creatures`. Where this and the sections above differ, this wins.

### The kind's flags (`creature.rs`)

- **`KindRow`** gained the flags the rules read in place of the old
  switch: `faints` (the faint line fells it), `dries` (running dry ends
  it), `clots` (its wounds clot and it takes bandages), `feels` (pain,
  surge, flinch), `breathes` (drowns, chokes, retches, suffocates, is
  knocked out), `vitals` (of Brain and Heart, the slots it dies without),
  `halved_ends`, `ooze` (the knob its wounds drain at) and `speed` (the
  range its speed figure is held to at spawn). The human's and the orc's
  rows are all "living" (every flag on, both organs vital, no ooze).
- **The undead's row:** fill human, forms (a man or a woman by
  `spawn.female_pm`), builds rolled as a man's, the human's grit knobs;
  no faint, no death by blood, no clotting, no pain, no breath; vital
  slot the Brain only; not ended cut in two; ooze `undead.ooze_pm`; speed
  held to 800..950. No matter or weight of its own (a man's).
- **`Profile::undead` is gone**; every reader reads the kind's row:
  `blood::settle` (`faints`; clotting by `clots`), `blood::knock_out`,
  `organs::retch`, `start`, `settle`, `water::drown`, `fire`'s choking
  (`breathes`), `pain::pain_of`, `take` (`feels`). `blood::undead(r,
  body)` now means "does not bleed out" (not `faints`), and is still the
  `blood` frame's fourth field, so `Stage.depth` gives it no woozy stage.
- **(call)** A knock-out is read as a breathing thing's (`breathes`): the
  design's table puts "is knocked out" in the breath row.

### Vitals (design 3.6)

- New table `vitals: (BodyId, Tissue) -> i64`, written by
  `bodies::fill_body` (every spawn, `R`, a respawn) and
  `growth::reform` from the spawn counts, by `creature::vitals_of(kind,
  brain, heart)`: `−alive_pm × count` for a vital slot, 0 for one that is
  not. `organ_ok` sums `vitals` with what is kept, where it summed the
  owed count from `baseline` before. `schema::alive_pm` is now public.
  For a man the rows are the same numbers (a caps test checks them
  against the old formula), so no pinned strike or caps test moved.
- `remove_body` removes a body's `vitals` with its `baseline`; loose
  bodies have none (as they have no `baseline`).
- `FORMAT_VERSION` 77, `SCHEMA_VERSION` 25.

### Its death rule (owner)

- **The heart:** a Heart row of 0, so with its whole heart gone it
  lives, bleeding dark from the wound.
- **The brain and the head:** as a man's. Brain taken or crushed past
  the limits ends it (`Brain`); a head cut off takes the brain to a
  loose piece (`Head`).
- **Cut in two:** `record_deaths` writes `Halved` (and the `down` DEAD
  row) only for a kind whose row says `halved_ends`. **(code's reality)**
  The body keeps the largest group holding torso voxels
  (`Anchor::Part(TORSO)`): cut through the hips, the upper half stays the
  body and fights on without legs; a cut through the trunk whose freed
  piece takes the head ends it by `Head`, as the owner's rule says.
- A cut cord in the neck: no signal below, no suffocation (it does not
  breathe), no death.
- Test: `strike::tests::an_undead_ends_only_by_its_brain_or_its_head`
  (records deaths directly: halved, heart, brain, head, for a man and an
  undead), `caps::tests::an_undead_lives_without_its_heart`.

### No belt, its blood, its looks

- **No bandages:** `respawn::spawn_suited` stocks 0 rolls for a kind that
  does not clot, and `bandage::stock_fresh` (`R`) too; a wrap is refused
  ("body <n> takes no bandage").
- **Oozing:** its wounds keep their drain on the row (the report's words
  and the page's drop rate read it), and `blood::settle` lets out
  `undead.ooze_pm` (300) of what that would let out, never clotting. Its
  pool runs down; dry, it goes on.
- **The page's drops** (`Blood.emit`'s new `oozeOf`, from
  `Creature.oozeOf`): an undead's wounds leave that share of a man's
  drops, never in pulses, always a drip's throw (never a spurt or spray),
  each drop the darkest of the four reds; none once its blood is at 0.
  Each landing carries `from`; `Paint.land(state, l, look)` lays an
  undead's landings in the tacky look (dark) where a man's are wet. They
  dry to brown as blood does.
- **Looks** (`creature.js`'s undead row): skin [150, 158, 132], muscle
  and arteries [110, 52, 48], eyes [196, 196, 182]; **(call)** its scar
  [176, 180, 162] (its skin, paler). `Voxels.exposed` takes `look.sore`
  false: no sore red by its cuts.
- **It never tires** (open question 1, as guessed): `Wind.setTireless`,
  set from the `kind` frame; its costs and trickles are 0, it never
  gasps, and its lungs are nothing to its store.

### The spawn and the panel

- `spawn.pin` 4000 pins an undead (the knob's top is now 4000). No
  `spawn.undead` weight yet: the rarer kinds enter the mix in slice 5.
- **(call) The panel's kind pin per body:** the ` menu's undead checkbox
  is now a row of buttons per body, man, orc, undead
  (`Creature.KINDS`), the body's own marked from the `kind` frame. It
  sends `kind <body> <kind>` (new line; `creature::set_kind`), which
  sets the profile's kind, keeps its form, voxels, blood and wounds, and
  rewrites its `vitals`. Only kinds whose fill is a man's can be set this
  way (`creature::settable`). The `undead <body> <0|1>` line stays, as
  kind 2 or 0.
- Knobs 416 → 417 (`undead.ooze_pm` 300000).

### Not done in 2

- The clone's mind by kind (fears, bandages, crawling after you, not
  saving itself from fire and water): the page's row carries `fears` and
  `bandages` false for the undead, but no layer reads them yet (slice 5).
  It does not try to wrap (it has no rolls and is refused).
- The readout's words by kind ("Dark blood oozes", "It does not stop.")
  and the death screen's killer (slice 5). The seen log says "You face an
  undead." through 1b's line.
- The duel simulator's undead rows (slice 5).
- Severed parts that stay alive (side list).
- Drops in the air are the darkest of the existing reds, not a colour of
  their own; blood stored on the server keeps no look, so after a reload
  an undead's old stains look as a man's dry ones.
- The page check (port 8099) saw the kind pin set both bodies undead and
  the player drawn grey-green in third person; its dark ooze, crawling
  with its legs off and a fight with an undead clone were not played. The
  first click of the pin after a page load did not bring the `kind` frame
  back once (the server had the kind: a reload showed it); later clicks
  did, and it was not seen again.

### Seams for 3 to 5

- A kind is now its row's flags: the skeleton (no fluid: `dries` and
  `faints` false, no pool to come in slice 3), the automaton (`dries`
  true, `faints` false, `clots` false, `vitals` the Brain slot).
- `vitals_of` takes any kind; the skeleton's and the automaton's core is
  the Brain slot, so their Heart rows are 0 by the same line.
- `creature::set_kind` refuses kinds whose fill is not a man's: slices 3
  and 4 need it to remake the body (`bodies::remake`) when the fill
  changes.
- `Creature.row` carries `fears`, `bandages`, `tires`, `dark`, `ooze` and
  `sore`; slice 4's oil is another `oozeOf`-style share and look.

## What was built: slice 3 (the skeleton)

Branch `creatures`. Where this and the sections above differ, this wins.

### Its row (`creature.rs`)

- **`KindRow`** gained: `fluid` (it has a pool and wounds that drain),
  `signal` (the tissue its signal floods through), `head_ends` (a head
  off is how it ended), `holds_by` (the knob its voxels hold by in the
  structural walk, in place of `sever.bridge_min`), and `muscle`, `fat`
  (figures it is held to, `creature::held`). The human's, orc's and
  undead's rows are as before on every one.
- **The skeleton's row:** kind 3, its own fill (so its own `shape_key`
  slot), no forms (always male), builds rolled as a man's; no fluid, no
  faint, no death by blood, no clotting, no pain, no breath; vital slot
  the Brain only (the core); not ended halved or beheaded; signal through
  Bone; holds by `skeleton.bridge_min`; muscle 1000, fat 0. Matter and
  densities a man's (bone is bone).
- `spawn.pin` 5000 pins one (the knob's top is now 5000). No
  `spawn.skeleton` weight yet (slice 5).
- **(call)** `held` is applied in `drawn`, `build::of` and
  `growth::formed`, so a skeleton's muscle and fat are 1000 and 0
  wherever its figures are read, and its shape key turns on its frame
  only.

### Its fill (`voxels::skeleton`)

- The human body of its shape, then: every cell the sculpt's bone holds
  (`sculpt::bone_of`, at any depth, so bone under the skin and the cord's
  cells inside the spine are kept) and the bone chains become Bone; the
  eye cells stay; everything else goes (the skull is empty). The orbit
  behind each eye stays bone, so each light touches its skull (no move
  was needed).
- **The core** (`sculpt::core`, `CORE_AT` [0, 1300, −10], `CORE_R` [46,
  50, 40]): the Brain slot in the torso, where it is not bone. 40 voxels
  in the default (the design's radii; it overlaps the spine).
- **Bridges:** while any bone is not face-joined to the core, a breadth
  first search from what is joined, through cells that were the body,
  finds the nearest loose bone, and the path is laid as Bone, with its
  mirror. **(call)** Nearest gap first: searching from the loose piece
  instead laid a line from the fingertips into the ribs. About 20
  bridges in the default (toes, rib arcs, clavicles, scapulae, the hip,
  the knuckles); never through an eye.
- **Weight:** default 1105 voxels, 16.1 kg (design guess 10 to 14 kg);
  frame 800 14.0 kg, 1250 19.5 kg. A man stays 8614 voxels, 76.7 kg
  (`the_default_build_is_todays_body` unchanged).
- Tests (`voxels::skeletons`): for each named frame and the frame's two
  ends: only bone, core and eyes; the core in the chest, none in the
  skull; every part holds bone; mirrored; every bone joined to the core;
  each eye touches its skull's bone.

### What moves it and what ends it

- `strike::signal_through(cells, tissue)` (`signal_of` is it with
  Nerve). For Bone every part answers for itself (every part has bone).
  The live strike and the re-form read the kind's tissue.
- **(code's reality) The structural walk:** with `sever.bridge_min` 3 a
  bone with no flesh round it does not conduct, and the first blow broke
  a skeleton into seven pieces. A kind may hold by its own knob,
  `skeleton.bridge_min` (1000: one structural neighbour), read per body
  in `Freed::commit`. Crushed bone still does not hold.
- **Deaths:** `record_deaths` writes `Head` only for a kind with
  `head_ends`; a skeleton beheaded lives, and one whose core is taken in
  the same blow dies `Brain` (the core). Halved: not for it.
- **No fluid:** no `blood` row at spawn (`blood::none`: also stands it up
  and wakes it, as `fill` does), so `settle` leaves it alone and the
  `blood` frame does not name it; `wounds::Ledger::write` writes a drain
  of 0 for a body (or piece) of a kind without a fluid.
- **No suit, no belt:** `creature::suited` (only a kind of a man's fill
  wears one); `spawn_suited`, `set_kind` and `R` dress a skeleton in
  nothing; its belt has no rolls (it does not clot).
- **`R`** keeps its kind (as the undead's), so it is remade of its own
  voxels.
- Tests: `strike::tests::a_skeletons_signal_runs_through_its_bone_from_its_core`
  (whole; elbow crushed; beheaded; spine cut below the core; core gone),
  `strike::apply_tests::a_skeleton_ends_only_by_its_core`,
  `a_skeletons_forearm_falls_to_a_charged_mace_at_the_elbow`,
  `creature::tests::the_pin_draws_a_skeleton_of_bone_and_a_core`.

### Maces and swords (code's reality, for the owner)

On the skeleton's forearm, strikes through one row (`row_sweep`):

| row | broadsword light | heavy | charged | mace light | heavy | charged |
|---|---|---|---|---|---|---|
| under the elbow | marks, holds | cut off | cut off | nothing | nothing | crushed off |
| mid-forearm | crushed off | cut off | cut off | nothing | nothing | crushed off |

The dagger does as the sword. The forearm's bone is two voxels across
mid-forearm, so whatever crushes or cuts those two frees it, and a
sword's heavy cuts a man's forearm bone too. So the rules alone do not
make maces beat swords here, as the owner's answer 5 hoped. Tried and
not kept: doubling the skeleton's bone shear (`kind_materials`) stopped
the dagger's heavy but not the broadsword's, and a stopped edge still
crushes the two voxels. Ways open: thicker limb bones in the skeleton's
fill; a harder shear and impact yield together; a rule of its own.

### The page

- `creature.js`: the skeleton's row: bone [226, 218, 196] (its joints'
  caps drawn as its bone), core and eyes [150, 220, 255], `fluid` false
  (`oozeOf` 0: no drops), `tires` false (open question 1 as guessed),
  `sore`, `fears`, `bandages` false; `Creature.glow(kind)`.
- **(call) The glow:** `Voxels.exposed`'s `look.glow` gives an intact
  voxel of a glowing slot the ao `Voxels.GLOW` (0, which the AO floor
  never gives), and the voxel shader draws such a voxel at its own
  colour, unlit. A crushed core is drawn dark, as any crushed voxel.
- **The panel's kind pin** offers the skeleton: `set_kind` to or from a
  kind of another fill remakes the body whole (`bodies::remake`), its
  figures kept (held), its belt and suit as its kind spawns with.

### The page check (port 8099)

The pin set the player and the clone to skeletons and `spawn.pin` to
5000; the player was drawn as one (16.1 kg), its eyes and the core
between its ribs pale blue. A fight with a skeleton clone was not seen:
after the pin the clone went to its stand ("clone: dress") and did not
come into view. The figures line still said fat 1000 after the pin (the
`figures` frame was not sent again; not looked into).

### Not done in 3

- The readout's words for a skeleton ("Bone splinters…", "The light
  behind its ribs…"), its slot names, the death screen's killer (slice
  5).
- The mind by kind (slice 5): the clone's Dress layer does not know a
  skeleton wears nothing made for a man and may walk to its stand to try;
  it does not know it cannot bandage.
- The duel simulator's skeleton rows (slice 5).
- Its sinking in water and its fire (no new code: it does not breathe,
  so it does not drown or choke; nothing on it is Skin, Fat or Muscle, so
  nothing chars) were not tested.
- No format bump: no row type changed (the design's guess). Knobs 417 to
  418 (`skeleton.bridge_min`).

### Seams for 4 and 5

- The automaton is a `KindRow` (its fill, `fluid` true, `dries` true,
  `signal` Nerve, `head_ends` false: its core is in its chest), and a
  fill step beside `voxels::skeleton` dispatched on `shape_key()[0]` in
  `fills_for`.
- `held` is where a kind's fixed figures go; `holds_by` where a kind's
  own structural number goes (plates, a frame).
- `creature::suited` and `creature::dress` are where the automaton's
  works plate (suit 5) goes.
- `Creature.row(kind).glow` and `Voxels.GLOW` serve any lit part (an
  automaton's lenses).

## What was built: slice 4 (the automaton)

Branch `creatures`. Where this and the sections above differ, this wins.
The owner's ruling held throughout: an automaton is a machine that can be
taken apart.

### Its row (`creature.rs`)

- **`KindRow`** gained: `frame`, `held_speed` (figures it is held to, with
  `muscle` and `fat`, in `held`), `pool` (the knob its pool is, in place of
  a capacity by weight), `refills` (its pool comes back once nothing
  drains), `chars` (fire chars its muscle), `oily` (its pool is oil: it
  lies on the place and burns), `slows` (the knob of the line below which
  it slows), `suit` (a suit it always wears), `bolted` (its plates cannot
  be taken off by itself or strapped, only pried), `jams` (crushed frame
  at a joint jams it). The other four kinds: `None`, `None`, `None`,
  true, true, false, `None`, `None`, false, false: as before.
- **The automaton's row:** kind 4, its own fill, no forms (always male);
  frame 1100, muscle 2000, fat 0, speed 900 whatever was rolled (so every
  automaton is one shape); no faint, dries (seizes at none left: a `Bled`
  death), no clotting, no pain, no breath; vital the Brain (its core);
  signal through Nerve (its wires); fluid; pool `auto.oil_ml` (4 l);
  never refills; nothing chars; oily; slows below `auto.slow_pm` of its
  oil; wears suit 5 (`works-plate`), bolted; jams. Matter: iron frame
  (Bone, density 4000), brass works for the rest (density 2500).
- **(call)** Its core is in its **head** (`head_ends` true): design 8.2
  put it there; slice 3's seam note said the chest. Followed the design.
- `spawn.pin` 6000 pins one (the knob's top is now 6000). No
  `spawn.automaton` weight yet (slice 5).
- `creature::slowed_pm` / `slowed_at`: 1000 at or above the line, else in
  step with what is left (half the line left: half pace). `pain::fit_pm`
  multiplies by it, so its swings and its pace both slow.

### Its fill (`voxels::automaton`)

- A man's body of its shape, then: no Skin, no Fat (the fat beside a lens
  becomes works so each lens is seated), the stomach, intestines, liver
  and spleen relabelled Gut (its gear train); every other slot a man's.
  A part that was only skin and fat (the fingers) is all frame.
- 5707 voxels, 125.6 kg bare; its works plate 3563 voxels (about 16.4 kg
  at `armour.plate_g`), about 142 kg in all (the design guessed 150). The
  man is untouched (8614 voxels, 76 705 g).

### Oil (`blood.rs`, `fire.rs`, the page)

- Its pool is oil and drains at a man's rates by slot (no ooze share).
  Burning, it loses `auto.burn_ul` a second (40 ml). It never comes back.
  At none left it seizes: a `Bled` death, no faint before it.
- What leaks lies on the place it stands on as oil (`fire::spill`, a
  hand's breadth), whole millilitres each settle, so it leaves a trail
  that burns. Only for a body with a stored stance (the clone); the
  player's leak is lost.
- A wound that drains keeps its body oiled (`oiled_ms`), so fire on it
  burns as on oil.
- Nothing on it chars (`chars` false).
- The page: its drops are oil (`Blood` shade 4, dark and glossy), its
  stains look 3 (`Paint.OIL`, never ages). **(call)** The server's paint
  rows carry no look bit for oil, so after a reload its stains are drawn
  as dry blood.
- Slowing on the page: `Creature.slowOf(kind, tuning, pm)` takes the
  larger of it and wooziness for the player's pace, the clone's dash and
  its woozy share.

### The works plate (`armour.rs`, `strike.rs`, `strap.rs`)

- Suit 5, `works-plate`: iron (`Stuff::Iron`, dark iron with brass
  rivets), weight 1 (a light plate's). Hung only on its own kind's stand;
  never offered to other kinds; `don` refuses it ("Its plates are bolted
  on.").
- **Knocked off:** a blow that pushes or removes more than
  `auto.knock_pm` (a quarter) of one works piece's voxels tears it off: it
  lies at its wearer's feet (no throw: velocity 0). Other plate is never
  knocked off.
- **Pried:** another body, standing near, holds E on a plate under its
  look: `pry <body> <target body> <piece>`, then `pry-done ...` after
  `auto.pry_ms` (3 s; half with an edged or pointed weapon in a hand; as a
  strip with one hand); let go: `pry-stop <body>`. The strap row's
  `what` is 2 (`PRY`), its target `(body << 4) | piece`. One piece at a
  time (its pair stays). The page (`pry.js`) picks the piece by the
  look's height and side and says "hold E: pry off its <piece>".
- The automaton cannot strip its own plates, nor can anyone strip them.
- The `suit` and `don` lines and `armour::choose` refuse suit 5: it is
  not chosen, it comes with the kind.

### Jams (`breaks.rs`, `strike.rs`, the page)

- `breaks` level 3, `JAMMED`. A blunt blow that crushes or dents frame
  (Bone) within `auto.jam_mm` (50 mm) of a joint (shoulder, elbow, wrist,
  hip, knee) jams the segment that joint turns. A jam stops the part
  working (the `part_works` gate is `level < 2`) and is kept by
  `recompute_from` until the bone breaks through (then it hangs, as any
  break).
- The page: `Rig.breaksOf` hangs only level 2, so a jammed limb stays
  where it is drawn; the doll's words say "jammed".

### Sinking (`water.rs`)

- No new code: by its density (frame, works and iron plate) it sinks; it
  does not breathe, so it does not drown.

### Knobs, format

- Knobs 418 to 424: `auto.oil_ml`, `auto.slow_pm`, `auto.knock_pm`,
  `auto.pry_ms`, `auto.burn_ul`, `auto.jam_mm`.
- No format bump (FORMAT 77, SCHEMA 25): no row type changed (the pry
  target is encoded in the strap's target, a jam is a break level, the
  suit an index; the new kind's materials are seeded rows).

### The page check (port 8099)

The kind pin (the ` panel's buttons) set the clone and then the player
to automatons. The player was drawn as one, 125.6 kg, in its works plate
(dark iron, brass rims, a brass ridge down the cuirass); the doll listed
sixteen "Works plate" pieces, and dragging the helmet to its feet said
"Its plates are bolted on." The suit chooser offered only the five
suits, not the works plate. Seen in the doll between the plates: some
red at the face and along the limbs, not explained (a man's muscle red
would mean the palette was not applied there; the third-person view
looked iron and brass throughout). The clone was not seen in the fight
(it was off behind the player; the view could not be turned without the
mouse). The figures line still said fat 1000 after the pin (as in 3).

### Not done in 4

- The page does not lock a jammed limb at its angle; it only does not
  hang it. Nothing on the page shows a jam but the doll.
- The pry's progress is not drawn on the HUD; the page assumes no blade
  (the server's clock decides). Reach is not checked by the server. The
  side picked by `Pry.target` was not tried with the real keys.
- The red seen in the doll's plate gaps (the page check above).
- No strike-level test of a jam (only the pure `breaks::jams` and the
  keep rule) and of a plate knocked off by a real blow (only
  `knock_off`). Oil lying on the place was not tested (the place's tops).
- Fire: the "nothing chars" rule and `oiled_ms` from a leaking wound have
  no test of their own.
- The readout's words for an automaton, its slot names (works, wires,
  pump, bellows, gear train), the death screen (slice 5).
- The mind (slice 5): the clone does not pry, and does not know its own
  plates cannot come off; the duel simulator has no automaton rows.

### Seams for 5

- `KindRow` carries every kind's rules; a `spawn.automaton` weight joins
  the mix in `kind_of` as the others do.
- The mind's Dress layer should skip a `bolted` body; a pry action for the
  clone is `strap::start(.., PRY, pry_target(..))` like its strips.
- Words: `Creature.row(kind)` is where the readout's slot names go (its
  `slots` colours already name nerve, heart, lung and gut).

## What was built: slice 5 (the mix and the mind)

Branch `creatures`. Where this and the sections above differ, this wins.

### The mix (`creature.rs`, `tuning.rs`)

- `WEIGHTS` holds all five kinds: `spawn.human` 50, `spawn.orc` 26 and
  (new) `spawn.undead`, `spawn.skeleton`, `spawn.automaton` 8 each (open
  question 5 as guessed). The kind is drawn from the spawn's one draw, as
  before; a human or an undead is a woman `spawn.female_pm` of the time.
  Over 10000 draws: about 5000 human, 2600 orc, 800 of each rarer kind.
- `spawn.pin` stays 0 by default (1 man ... 6 automaton).
- **Code's reality:** the suits and belts by kind were already laid in
  slices 2 to 4 (`respawn::spawn_suited`, `creature::dress`, the belt only
  for a kind that clots); nothing new was needed there.
- Knobs 424 to 427. No format or schema bump (FORMAT 77, SCHEMA 25).

### The mind by kind (design 10.2)

- `Creature.mind(kind)` gives the flags: `fears`, `bandages`, `dresses`,
  `breathes`, `fire` and `water` ("save", "walk" or "none"). `main.js`
  puts them on the clone's view (`Bout.view`'s `self.kind`) and on the
  hazard layer's ctx; a man, a woman and an orc have a man's flags, so
  their clone is today's exactly.
- **Feet:** a kind that does not fear (undead, skeleton, automaton) is
  never careful for being hurt and never helpless: with no hand that
  grasps, or disarmed with nothing to take, it comes on; off its feet it
  is the plain mind's (it crawls to you and swings), never cowering or
  pleading. So Cower never flees, cowers or pleads for it.
- **Mend:** `ctx.bandages` false: it never wraps.
- **Dress (the leftover from slices 3 and 4):** a skeleton (nothing made
  for a man) and an automaton (bolted) never go to the stand. The undead
  still does (it wears a man's suit). The clone of any kind came out and
  fought in the page check.
- **Hazard:** the undead and the skeleton do not save themselves from
  fire, water or smoke (their map still costs spikes and drops). The
  automaton walks off a fire (never to water, never rolling), walks the
  bottom out of deep water and never puts down or sheds; no breath, so no
  smoke.
- **Senses:** no change was needed: a headless skeleton has no eye caps,
  so `Sight.blind` gives the blind rule already.

### The words (design 11)

- **The seen log:** "You face a man." / "a woman" / "an undead woman" for
  every new opponent (`Creature.a`), not only the rarer kinds. An
  undead's blood "Dark blood oozes from its left leg."; a part off "Its
  left forearm comes off. It keeps coming." (legs: "It drags itself after
  you."). A skeleton: no blood lines; "Bone splinters in its right arm."
  (a break), "Its left forearm falls away.", "Its skull flies off. It
  turns toward the sound.", its eye lights going out. An automaton: "Oil
  spurts from ...", "Its right arm locks." (a jam), "Its right arm bends."
  (a broken frame), "It is leaking oil. It slows." (past the woozy line),
  its lenses going dark. Heard: "You hear bone clatter." (a skeleton's
  blows and falls), "You hear metal ring." (an automaton's blows),
  "You hear grinding." (a jam).
- **(call)** Not built: "It does not stop.", "It gropes blindly.", "Its
  ribs give.", "The light behind its ribs flickers.", "Your sword glances
  off its plate.", "Its plate dents.", "Its breastplate tears away.": the
  page's events carry no tissues or plates for the seen log (only the
  report has them).
- **The report:** a kind's slot words (`Creature.row().words`): "into the
  core", "into the pump", "opened an oil line", "cut the linkage", "to the
  frame", "crushed the frame", "jammed the forearm"; its end
  (`ended`): undead "Its skull was crushed." / "Its head came off.",
  skeleton "The light behind its ribs went out.", automaton "Its core was
  smashed." / "Its oil ran out. It seized.". A man's and an orc's as
  before.
- **The death screen:** `Mortal.cause(death, killer)`: killed by the
  clone it names its kind: "Decapitated by the orc's axe", "Bled out from
  the skeleton's sword wound to the left thigh". Not told (drowned,
  smoke, a fall): as before.

### Leftovers fixed (each its own commit)

- The figures line said "fat 1000" for a fat of 0: its `n()` took 0 for
  "not told". Now 0 is shown as 0.
- The TAB doll's red in the automaton: the doll was drawn in the human
  palette (`Voxels.look` without the kind's `kindLook`); now in the
  kind's palette, and drawn again when the kind changes. Seen iron and
  brass throughout in the page check.
- The skeleton keeps the humans' shared bones (owner): unchanged.

### The duel simulator (`DUEL_SIM_KIND=1`, `CREATURE_ROWS`)

- 40 s × 8 seeds. Whole, against the still / across / circling players
  (blows a minute, land %): man 21.9/100, 23.3/64, 16.9/79; woman the
  same (the sim has no sculpt); undead 21.6/100, 23.3/73, 13.3/89;
  skeleton 21.9/100, 22.9/66, 18.2/84; automaton 21.0/95, 24.0/66,
  2.3/67 (its slow walk cannot keep up with a circling player, as the
  pudgy orc's 1.5).
- `undeadlegs` (crawling, the player still then backing off at 0.15 m/s
  after 15 s): reaches you at 7.3 s, 28.5 blows a minute, never feared.
- `undeadhurt` (no hands, nothing to take): reaches you at 2.1 s and comes
  on with its fists (15.9 a minute, 40 of 85 landed); a man so is
  helpless all 40 s.
- `headless` (blind, the player stepping and swinging, 1.8 m off): hears
  87 noises, 20 blind swings, 99 of 160 blows land; against a still,
  silent player: no blow at all.
- `oil` (full to dry over 40 s): blows a minute by tenths of oil used
  15 19 26 24 17 24 19 21 11 0; metres a minute walked 53 43 44 44 44 41
  33 25 17 3; it seizes at 40 s; never wraps or flees.
- `jam elbow`: its sword dropped at its feet, it takes it up in the left
  hand at once (8 of 8) and lands 110 of 112. `jam knee` (on one knee):
  34.9 a minute, 182 of 186 (its blade is posed from a standing root: a
  stand-in).
- `sink` (the automaton in the cistern): it walks the bottom to the bank
  and stands under the water at its wall: **out 0 of 8** (the cistern's
  sides are walls, no slope out); it never sheds or puts down. The man in
  heavy plate (`cisternplate`) sheds nine kinds and floats out at 18 s.
- Without `DUEL_SIM_KIND` every row is as before: the 40 s × 8 table was
  diffed against the slice-4 sim and is the same.

### The page check (port 8099)

The clone was pinned undead, skeleton and automaton in turn (the `
panel's kind buttons): each came up to the player and fought ("fight"
mode, no stand trip for the skeleton and the automaton; the undead went
to its stand first, as a man does). The log said "You hear a blow land."
by the undead and "You hear bone clatter." by the skeleton. The player
pinned automaton: the figures line said "frame 1100 muscle 2000 fat 0
... 125.6 kg", and the TAB doll was iron and brass, no red.
**Not seen:** the browser pane ran at about 1 frame a second (hidden or
covered), so the clone's map of the place (grown 3 ms a frame) never
finished and the clone stood stuck in the ditch on its way to the stand,
for any kind; the check grew the map and moved the player to the clone
from the console (a temporary debug hook, not committed). At that frame
rate its senses kept the player as "memory", so its blows were few. The
death screen's killer and the report's words were checked by unit test
only.

### Not done in 5

- `skeletonpush`: the duel simulator has no push of blows or shoves on a
  body; a skeleton thrown by its lightness was not measured.
- The seen log's lines that need tissues or plates (see the call above).
- The clone does not pry (the player can); the page still does not lock
  a jammed limb at its angle.
- The automaton cannot leave the cistern: the cistern has no slope out
  (a place question, not a mind one).
- A crawling or kneeling clone's blows in the sim are posed from a
  standing root.

### What is left after project 8

- The owner's playtest of slices 2 to 5 as a whole (design 16), and the
  open questions 1 to 5 as guessed.
- The side list (section 17): parts that stay alive, the rarer kinds as
  women, plate for a skeleton, rust, repair, an undead that rises.
- Mobs (the next project, answer 3): the seams in section 13 are
  as they were; every kind lookup takes a body id.
- Merge `creatures` to `main` on the owner's word.

## The automaton as a doll (owner, after slice 5)

Branch `creatures`. Where this and the sections above differ, this wins.

The owner, on the slice 5 look: "a little bit too detailed ... almost
looks like just an ordinary man wearing armor. I'd prefer if its features
were smoother, maybe a little bit more like an unarmored or unclothed
humanoid, but with clear seams or sort of like doll joints around the
angles ... having a metallic overall coloration for it is totally fine."
The owner chose option A: **the works plates become the doll's own
shell**, flush with its body, their edges its seams; they still knock and
pry off piece by piece, opening a gap onto the works. Smooth until
damaged.

### Its form (`sculpt.rs`, `build.rs`, `voxels.rs`)

- A sculpt form of its own, `sculpt::DOLL` (2), never stored: a `Build`
  of the automaton kind is still male; `Build::shape` gives the sculpt
  the doll. Every number that differs by form is the man's.
- `sculpt::doll`: a mannequin of the man's joints and height (every
  pivot, rig, swing and the core in its head as before). An egg of a head
  with no nose, jaw or chin (a soft brow keeps the lenses' row on the
  face), a plain neck, a smooth chest, belly and pelvis (no pectorals,
  lats, trapezius or deltoids), plain tapered limbs (no biceps, triceps or
  quads; a soft calf), the man's paddle hands and feet.
- **Ball joints** (`sculpt::DOLL_BALLS`): spheres at the head on its
  neck, the shoulders, elbows, wrists, hips, knees and ankles, a little
  wider than the limb either side and joined to it with no blend. In the
  fill (`voxels::automaton`) a ball is frame (Bone) to its surface, skin
  and all, and the skin over a line or the linkage where it passes out of
  a ball is kept as frame, so no oil line or wire is ever bare.
- The rest of its step as slice 4 (no skin, no fat, the gut its gear
  train, the lenses seated).
- **Weight:** 4134 voxels, 103.0 kg bare (was 5707, 125.6 kg); its works
  plate 2453 voxels (was 3563), about 114 kg in all (was about 142). The
  man is untouched (8614 voxels, 76 705 g).

### Its shell (`armour.rs`)

- The works plate is the one-layer shell where its skin would be, so it
  follows the doll's contour. For the works plate only: the helmet
  covers the face but for the lenses (the lenses look out flush through
  it); no plate over a ball (nor beyond a ball's surface); no armpit,
  elbow or knee gaps; no ridge, brow or cops.
- **Colours:** one smooth pale metal [150, 154, 162]; its seams and its
  edges at the balls a dark groove [52, 54, 62] (design 8.2's dark iron
  with brass rims is gone). Seams run where pieces meet (the waist, the
  neck, the knees' and elbows' balls) and round every ball.
- Knocked off and pried off as slice 4 (unchanged code and tests): the
  piece leaves a gap one voxel deep onto the brass works.

### The page

- Its frame (and so its balls) gunmetal [112, 114, 124], a shade darker
  than the shell (was dark iron [78, 80, 88], which read as holes).
- `Creature.row(4).flush`: its shell is shaded as the body's surface:
  `Voxels.exposed`'s `look.under` counts the body under the shell as
  solid for the normals and creases (a one-voxel shell shaded alone came
  out blotched). Every other kind's plate is drawn as before.
- The TAB doll: a body voxel the flush shell closes over on every side is
  drawn in the plate's colour, so a turned doll shows no works through
  its hairline gaps.
- No format bump (FORMAT 77, SCHEMA 25): no row changed. An automaton
  already stored keeps its old voxels and plates until it is made anew
  (a respawn, or the kind pin).

### The page check (port 8099)

The player pinned automaton: in third person from behind, a smooth grey
doll with dark seams and round joints; in the TAB doll, from the front
and turned, a featureless head with its two lenses lit, a smooth torso,
a seam at the waist, balls at every joint. A pry line (`pry 2 1 2`, sent
from the console) took off its cuirass: the brass works showed in its
place and the piece lay at its feet. **Not seen:** the doll from the
front in the world (the view cannot be turned without the mouse); a
plate knocked off by a real blow; the clone as a doll in a fight.
