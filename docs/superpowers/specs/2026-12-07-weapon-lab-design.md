# The weapon lab: weapons designed voxel by voxel

**Status:** approved by the owner 2026-12-07 ("approve"), with every call as
written.

Project 13 in `docs/BACKLOG.md`. Builds on items as matter
(`2026-11-23-items-as-matter-design.md`, 6a to 6c) and the force model
(`2026-11-18-force-model-design.md`, `game/src/force.rs`).

Lines marked **(owner)** are the owner's words or direct answers. Lines
marked **(call)** are the designer's choices, for the owner to check.
Everything else is left to the builder.

## 1. What the owner asked for

- **(owner, earlier)** "a parallel app to the current test level: a weapon
  lab that lets me or you design/model weapons… the placement of voxels, and
  assigning material/weight/whatever else to them".
- **(owner, 2026-12-07)** A separate page served by the same server, with a
  way to try a design in the arena.
- **(owner)** "I'd prefer voxels contain all of the information they need to
  work in the game context, in terms of simulating physical dynamics."
- **(owner)** "It would be nice to be able to specify hit zones, i.e. 'this
  part is edged' and even test weapons in the lab environment (i.e. this is
  how a blade affects various static materials)".
- **(owner)** Hold and swing come from templates: "good to lean into weapon
  animation/hold templating so despite weapon designs, they have a solid
  base of usability".
- **(owner)** Keep the editor simple. "I intend for this interface to be
  driven by agents most of the time, so agents should use this actual lab
  capability/ui to build additional weapons."
- **(owner)** Designs saved live and exported as a file; "would be good for
  the format to be portable such that other players could mod or design
  their own weapons and easily import them into other games using this
  'engine'".
- **(owner)** Melee weapons only for now.
- **(owner)** "we should port over all 'old' style weapons into this new
  system as a distinct step".

## 2. Goals, non-goals, anti-goals

Goals
- A weapon is its voxels. Weight, balance, turning resistance, reach, hit
  zones and collision follow from them, with nothing kept beside them.
- A page, `/lab`, where a weapon is built, read, tested on still targets and
  sent to the arena.
- Every action in the lab is a text command; the buttons send the same
  commands. Agents build weapons through that same page.
- One self-contained, versioned, plain-text weapon file that another game on
  this engine can read without this game's tables.
- Every existing weapon ported into the new form, as its own last step.

Non-goals (for now)
- Shields (they need a plate outline), bows, thrown weapons, firearms,
  armour pieces.
- New swings or poses: a lab weapon uses an existing template's.
- Editing materials in the lab (they are read, not changed; section 9).
- Players using the lab in a real game; this is the debug arena's tool.

Anti-goals
- No hidden parts list, weight field or "stat" a design can set apart from
  its voxels.
- No mode where the page edits something a command cannot.
- **Until the port (section 11), every existing weapon gives exactly the
  rows and wounds it gives today**: no pin moves in slices 1 to 4.

## 3. What exists today

- Items are 20 mm voxels (`game/models/items.txt`, read by
  `game/src/items.rs`), each with a material (9: steel, iron, wood, leather,
  padding, obsidian, stone, mail, cloth; `arms::ITEM_MATERIALS`), a purpose
  (edge, point, face, plain), a zone and a part.
- **Weight does not come from the voxels.** It comes from each row's
  `parts`: rods of length × width × thickness of one material. The
  broadsword's blade is 900 × 38 × 3 mm of steel, about 0.8 kg; its voxels,
  as full 20 mm cubes of steel (62.8 g each), would weigh about 5.6 kg. Each
  voxel only carries its part's share.
- Zones (contact kind, half thickness, contact area, pointed, spikes, soft,
  pierce) and the clash solids are typed in by hand per row.
- The swing family (blade, blade2, spear, dagger, fists, shield) is worked
  out from the row's shape (`Attack.style`). The force model already derives
  every blow's force and timing from the weapon's mass, turning resistance
  and reach against a reference weapon (the broadsword for blades, the mace
  for hafted heads, the spear for thrusts).

So the lab needs one real change in the game: voxels that carry their own
matter. The rest of what a weapon needs is already derived or can be.

## 4. Voxels that carry everything

Each voxel of a lab weapon has:

- its place (x, y, z on the 20 mm grid; y along the weapon);
- **material**: a key of the file's own materials (section 9);
- **fill**: how much of its 20 mm cube is material, as a thickness in whole
  millimetres across the weapon's flat (1 to 20). **(call)** A blade is one
  voxel thick on the grid but about 3 mm thick in fact; fill says so. A
  mace's head is 20. Thickness, not a volume share, because it is what an
  edge, a dent and a contact width all read;
- **purpose**: edge, point, face, plain, or **grip** (new: where hands go);
- **zone**: which hit zone it belongs to (section 5), or none;
- its colour.

From these, at load and after every change (all integer, as today):

- **mass** = Σ 20 × 20 × fill mm³ × density;
- **balance**: the centre of mass along the length, from the grip;
- **turning resistance** `I` about the hand: Σ mass × distance². (As
  built in slice 1: each row's voxels of one material and fill are a
  uniform rod, runs of identical rows joined, so the force model weighs and
  turns them by its own rule unchanged.)
- **reach**: the farthest voxel joined to the grip (today's rule after
  damage, now the rule always);
- **grip length and base**: the grip voxels' extent; the base is where the
  grip ends;
- **solids**: the clash and guard capsules from the voxels' extent along the
  length and their widest fill, as today's capsules (never per-voxel
  collision).

Damage then needs no shares: a lost voxel takes its own mass and its own
`I` with it.

## 5. Hit zones

- **(owner)** A zone is painted onto voxels: select voxels, say what they
  are. A zone has a contact kind (edged, blunt, piercing) and its flags
  (pointed, soft, spikes, pierce per mille), as today's `Zone`.
- **(call)** Its extent along the weapon (`from_mm`, `to_mm`) is its
  voxels'; its half thickness is half its voxels' greatest fill. So only
  the kind and flags are typed; the numbers come from the shape.
- (As built in slice 1:) the contact area (`Zone::contact_area`) turned out
  to be a tuning figure for how a blow spreads (edged 20 to 60, blunt 1700
  to 2500 in the seed), not a geometric area, so it is not derived: a zone
  takes its contact's usual figure (45 edged, 1900 otherwise) or an `area`
  it gives.
- **(call)** Purpose and zone stay separate, as now: an edged zone's outer
  voxels are `edge`, its inner ones `plain`. The lab offers "mark edges" on a
  zone (the outermost voxels of each row, as the exporter does today), and
  any voxel can be repainted.
- The readout shows each zone as a coloured band with its derived numbers.

## 6. Hold and swing templates

- **(owner)** A weapon picks a template; the template gives it a sound hold
  and swings whatever its shape.
- **(call)** Templates are today's families, named for what they feel like:
  **sword** (blade, one hand), **great sword** (blade2), **hafted** (the
  mace's rows: a head on a haft), **spear** (two hands, thrusts), **dagger**
  (stabs). Each names its hands (1 or 2), its swing family, and its force
  reference. The force model then scales force and timing by the weapon's
  own mass, `I` and reach, exactly as it does for today's weapons.
- **(call)** The hands go on the grip voxels: the near hand at the base end
  of the grip, the far hand (two hands) at the template's spacing along it. A
  template refuses a design that cannot be held by it (no grip voxels, or a
  grip too short for two hands) and says why.
- The template is checked against the shape and warns, without refusing,
  when they disagree (a "dagger" 900 mm long; a "spear" with no point).

- (As built in slice 3:) the game decides how any weapon is swung from its
  shape (the force model's family, the page's swing style: a short point
  stabs, a spear's point thrusts, a blunt first zone and a head is a hafted
  weapon, else a blade). So the template does not override the shape: each
  template refuses a shape the game would swing as another one, and says
  which template it is or what to change. The hands go where the game puts
  them for every weapon, by the grip's length, which must be at least
  80 mm for one hand and 140 mm for two (the seed's shortest are the
  dagger's 100 and the sledgehammer's 150). The readout warns, without
  refusing, of an edged zone with no edge voxels, a pointed zone with no
  point voxel, a hafted head with no face voxels, a weight under two fifths
  or over two and a half times the template weapon's, and a length odd for
  the hands.

## 7. The lab page

- `/lab` on the game server, plain JS on the voxel renderer, no build step.
- **(owner)** Simple: an orbit view of the weapon on its grid; click a face
  to add a voxel, click with a modifier to remove one; a mirror toggle
  (across the flat and across the width); a material palette; a fill slider;
  a purpose brush; a zone painter; box fill and clear.
- **Open from**: any existing weapon (as a template to start from), a blank
  grid, or an imported file.
- **The readout**, always visible: mass, balance, `I`, reach, grip, each zone
  and its numbers, the template and any warnings, and the force model's
  derived light and heavy rows (force, wind-up, active, recover) beside the
  reference's.
- **Try it**: saves and puts the design in the player's hand in the arena
  (the backtick menu's path), opening the arena in a new tab.

- (As built in slice 2:) the page draws with its own small WebGL2 view in
  `game/client/lab.js` rather than the game's renderer, which is bound to
  the arena; it draws each voxel at its fill across the flat. Views: look,
  purpose, zone, material. Drag turns, right-drag moves, the wheel zooms;
  click adds, shift-click removes, alt-click paints.
- (As built in slice 2:) "try it" opens `/?lab=<design>`; once the player
  has chosen a body and suit there, the design is put in their right hand.
  The backtick menu lists every lab weapon for either hand of either body.

## 8. Driven by agents

- **(owner)** Agents use the same lab, not a side door.
- **(call)** Every action is a line of a small command language, run by
  the page; every button, click and slider sends a command and shows it in a
  console at the foot of the page. Typing a command there does what the
  button does. A sketch (the builder settles the words):

  ```
  new blank | open broadsword | import <file text>
  set 0 12 0 steel 3 edge        # x y z material fill purpose
  box 0 0 0  0 44 1 steel 3 plain
  clear 0 44 0
  mirror width on
  zone blade edged pointed       # paint the selection
  grip 0 -6 0  0 -1 0
  template sword
  readout                        # prints the readout as text
  test plate thrust heavy        # section 10
  save | export | try
  ```

- `readout` and `test` print their results as text in the console, so an
  agent reads what a person sees. `window.Lab.run(line)` runs a line and
  returns its printed result: an agent drives the page through Playwright,
  sees the same view, and can screenshot it.
- A script (many lines) can be pasted or loaded and runs line by line,
  stopping at the first refused line with its reason.

## 9. The weapon file

- **(owner)** Portable: one file is everything another game on this engine
  needs. **(call)** Plain text, line by line like `items.txt`, so a person or
  an agent can read and write it by hand:

  ```
  clash-weapon 1
  name broadsword
  voxel_mm 20
  template sword
  material steel 7850 400 600 300 500 50 1000 0 4000 850
  material wood 700 60 95 30 85 300 0 0 1000 850
  zone blade edged pointed pierce 1000
  voxel 0 12 0 steel 3 edge blade bcc2cc
  ...
  ```

- **(call)** The file carries the full row of every material it uses
  (density and the strength, keenness and point numbers), so it stands
  alone. On import, a material whose key the game already has must match
  its row; one that differs, or a key the game lacks, is shown and refused
  until the owner says otherwise (the lab does not grow new materials on its
  own; side list).
- Nothing derived is stored (mass, zones' extents, reach): a reader derives
  them by section 4's rules, which a format document beside the file
  (`docs/weapon-format.md`) sets out for other games.
- **Saving**: the lab saves designs in the game's database, so they can be
  tried at once. **Export** writes the file (download, or into
  `game/models/weapons/<name>.txt` when run locally) to commit; the server
  loads every file in that folder as seed weapons. **(call)** A database
  format bump moves the stored arena aside, and lab designs with it; the
  exported files are the lasting copy, and the lab says so when a design has
  changes not yet exported.
- (As built in slice 2:) saved designs are kept as files on the server,
  `{data}/lab/<name>.txt` (`BOG_DATA_DIR`), read at start, so they outlive a
  format bump and are shared by every arena; an arena takes a design's rows
  when one is given there (`lab::seed_one`), and a save that changes a
  design remakes its copies already in that arena. The game's own weapon
  names (and the shipped lab weapons') are refused as design names.
- (As built in slice 2:) any existing weapon but the shields opens as a
  starting point: its voxels, each at its part's thickness as fill (at most
  20 mm), the voxels on its grip, shaft or haft marked `grip`. Its weight is
  then its voxels', which for most weapons is heavier than its parts list
  (the drawn heads are bigger than the rods); the port (section 11) has to
  choose fills that keep each weapon's weight. Three drawn looks have a gap
  the lab refuses until filled: the epee's and the rapier's between hilt
  and blade, and one of the morning star's spikes.

## 10. The test bench

- **(owner)** Strike still targets in the lab and see what the weapon does
  to them, and what they do to it.
- **(call)** Targets, all built from what the game already strikes, so the
  bench runs the game's own strike and wear rules unchanged:
  - a still body standing on a post, unarmoured or in padded cloth, mail or
    plate (flesh, cloth, mail and plate in one);
  - a stone block (the swing-into-stone path of items as matter 2b);
  - a wooden post (a new still item of wood).
- A test is a template swing (`light`, `heavy`, `thrust`, chosen from the
  template's) at a chosen strength, striking a chosen place. The bench shows
  the target's wound or mark and the weapon's own nicks, prints both as text
  (section 8), and resets on the next test.

(As built in slice 4: `game/src/lab/bench.rs`, served at `/lab/bench` and
driven by the page's `test [target] [attack] [place] [cut|stab] [strength‰]`
command and a row of target buttons. Each test makes an arena of its own in
memory, gives the design (saved or not) to the player's right hand, strikes
once and drops the arena, so a test never touches a real one. Targets: `body`
(the clone, bare), `cloth`, `mail`, `light-plate`, `heavy-plate` (the clone in
that suit, its own sword and shield put down), `stone` (the floor, through
`stone::meet`) and `post` (the plan's first timber block, a gallery post,
through `stone::meet` naming the block, so `matter::strike` takes it). Body
places: forearm, upper-arm, chest, belly, thigh, neck. The chest and belly
are cut by a blade sweeping front to back through the row (it may meet the
hanging arms too, as such a cut would); a limb is cut from its outer side, the
blade stopping 10 mm past the limb so the body beside it is spared; a stab
drives the point in along the body's facing. The blow lands mid-way along the
first edged zone (a cut) or at the end of the first pointed one (a stab).
Strength is the player's muscle per mille on a body, and the share of the
attack's usual speed (12, 8 or 6 m/s for heavy, light or a stab) on stone and
timber. The report is lines of text plus the figures behind them: armour
voxels gone and dented, body voxels cut and crushed, force and absorbed, each
wound (part, size, bleed class, artery, severed, on the piece cut off),
broken bones, the post's level before and after, and the weapon's own voxels
chipped off and nicked, by zone. A design not saved is tested by lending its
model to `items::model` on the test's thread only; each distinct model is kept
once, so testing the same design again costs nothing new.)

(As built for the flail, its slice 5, 2026-12-08: the page reads and writes
version 2 files. The held part is the design's voxels, edited as any
weapon's; the head's voxels and the `chain` line are kept as the file gave
them and written back (`writeText`; a node test reads, writes and reads
both flails again). The head is drawn hanging from the chain's fixing, over
the cap's side in a quarter turn and then straight down at full stretch,
each link a thin box. The readout adds the head's weight, the chain's
length and weight, the reach at full stretch (the hand to the head's far
side), and the fastest each named build can spin the head
(`lab::flail_figures`: `flail::Spec::most` at that build's might, the
server's own bound). The bench's `spun` way (`test body chest spun`)
sweeps the head through the place at that speed for the player's body, its
chain straight out to the haft, by `strike::apply_flail` (the flail's
judge, as a fight's line); on stone and timber the head meets at that
speed (`stone::meet`, attack `flail`). A design not saved lends its head
and chain to `lab::flail_of` on the test's thread, as its model.)

## 11. The port of today's weapons (a distinct, last step)

- **(owner)** Every old-style weapon becomes a lab file, and the parts lists
  go.
- **(call)** Each weapon's fill is chosen so that each part's voxels weigh
  its part's grams (the broadsword's blade, about 3 mm), so its mass is kept.
  Its balance and `I` will move a little: voxels at their centres are not
  uniform rods. Its zones are recomputed from the voxels.
- **Those small moves change derived rows, and so pins.** The port is built
  with every moved pin listed, each with its old and new figure, and shown to
  the owner before anything is re-recorded (the standing rule). The owner may
  instead keep a weapon's reference rows by hand where its feel matters (the
  broadsword, the mace and the spear are the force model's references).
- It runs after the other weapon work in flight (the new melee and ranged
  weapons) has merged, so it ports those too.

## 12. Slices

1. **Voxel matter.** The file format and its reader; section 4's derivations
   and section 5's zones on the server; a lab weapon loads from a
   hand-written file into the backtick menu and fights. Old weapons untouched.
2. **The page.** `/lab`: view, edit, readout, command console,
   `window.Lab.run`, save, import, export, try it.
3. **Templates in full.** Section 6's holds, refusals and warnings.
4. **The test bench.**
5. **The port** (section 11).

## 13. For the owner

- Fill as a thickness per voxel (section 4) rather than smaller voxels.
- New materials refused on import for now (section 9).
- The port's moved pins shown before any re-record, or the three reference
  weapons kept by hand (section 11).
- Whether `/lab` is served on the deployed site too, or only locally.
  **(call)** Both: it changes nothing in a duel until "try it" is pressed.
