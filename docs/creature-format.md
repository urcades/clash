# The creature format

One plain-text file is one creature: what it is made of, its parts and how
they move, its shapes, its organs, its colours, and what its maker expects
of it. An agent asked for "a chimera with a tough hide and a weak spot on
its forehead" writes one of these, runs the checker, mends what it says,
and looks at the result.

    cargo run --release -p duel --example creature -- game/models/creatures/hydra.txt
    # then /creatures#hydra on a running server, to look at it

The checker prints what is so (size, weight, what each brain moves, how
well each organ is covered) and a line beginning `WRONG` for each fault. It
ends "sound" when there is nothing to mend.

**Where this stands.** A creature made here can be sculpted, checked, moved
and looked at (slice 1), and have a body in the game (slice 2): as many parts
as its file gives it, each a part the damage code strikes, cuts and drops, with
its own organs and nerves, and fight back with what its file says strikes
(slice 3). It dies as anything does, by its brain, its heart or its blood. The giant crab stands in the meadow
(`/?meadow=1`). The code is `game/src/creature_lab.rs` (the file) and
`game/src/plan.rs` (its body in the game); the page's are
`game/client/creatures.js` and `game/client/plans.js`. The game's own creatures
are in `game/models/creatures/`, and a new one is added to `FILES`.

**Giving one a body in the game.** Add it to `PLANS` in `plan.rs` and to `LIST`
in `plans.js` with a kind of its own and the first of its part numbers (a man's
are 0 to 15; there are 256 in all, and at most 64 parts a creature), and give
the kind its words in `client/creature.js`. Up to 40 parts can be drawn. What each
material does under a blow comes from the figures in its file. To strike it
without the page:

    cargo run --release -p duel --example crab -- broadsword:sweep:leg-l-b-2

## How a file reads

It begins `clash-creature 1`. Then a line for each thing, in any order that
names a thing before it is used. A line beginning `#`, and the rest of a
line after ` # `, is a remark.

- **Places** are in millimetres in the world, with the creature standing in
  the pose it is sculpted in: `x` to its left, `y` up from the floor, `z` to
  its front. A man is 1,750 high; a voxel is 20.
- **`~` does a line twice**, the second time mirrored. In the first pass
  each `~` in a name becomes `-l`, in the second `-r`: `leg~-a` makes
  `leg-l-a` and `leg-r-a`. On the first word (`ball~ body ...`) it only
  mirrors the shape.
- **Parts by pattern**: where a line takes `<parts>`, write a name, a name
  with one `*` (`leg*-3`), several joined by commas, or `*` for all.

| Line | What it does |
|---|---|
| `name` `title` `about` | its key, the name people read, a sentence or two (more `about` lines run on) |
| `blood <none or a word>` | what it bleeds |
| `blend <mm>` | how softly shapes run together (20) |
| `scale <k>` | everything after it, `k` times as big; before the first part |
| `material <key> <job> <kg/m3> <shear yield> <shear fail> <impact yield> <impact fail> <absorb> <#colour>` | a material; see below |
| `cracks <material> <force> <mm>` | a material that `holds` and is brittle, as a shell is. A hard blunt head that lands on it with this force (or a pick with half of it) breaks a piece out, so far round the blow, and cracks what lies round that; at half the force it only cracks, and what was cracked already breaks out. A mace's heavy swing brings about 800, fully wound up 2,000; its quick one 140 to 350. Without this line it only dents |
| `layers <key> <material> <mm> <material> <mm> ... <material>` | from the outside in; the last goes on to the middle |
| `part <name> <job> <parent> <x y z> <layers>` | a part, and where its joint is. The first is the trunk, parent `-` |
| `leg` or `arm <name> <parent> <layers> <x y z r> <x y z r> ...` | a jointed limb: a part for each straight piece, `name-1`, `name-2`, ... |
| `chain <name> <job> <parent> <layers> <n> <x y z r> ...` | a bending limb (a neck, a tail, a tentacle): `n` parts along a smooth curve through the points |
| `ball <part> <x y z> <rx ry rz> [turn <x y z>]` | an ellipsoid, turned by degrees round each axis |
| `gem ...` for `ball ...` | the same, cut flat like a stone; anywhere a ball may stand |
| `limb <part> <x y z r> <x y z r> ...` | a string of tapering rods; a last radius near 0 is a spike |
| `carve <parts> ball ...` or `limb ...` | takes the shape away (a socket, a crack, a hollow) |
| `patch <layers> <parts> ball ...` or `limb ...` | other layers inside the shape: a soft belly, a weak forehead, a stone plate |
| `gap <layers> <mm> <parts>` | other layers round those parts' joints: the soft film between plates |
| `rough <parts> <mm> <mm across>` | an uneven surface |
| `organ <name> <material> <part> ball ...` | a brain, a gem, a heart, a gill, an eye. More lines of the same name add to it, and its shapes run together: a lung is three lobes, a bowel one long `limb`. What thinks or sees is there even where no shape is, so an eye stands out; the rest keeps under the skin, and is a little uneven |
| `wire <material> <mm> <organ> <parts>` | a nerve from the organ to each part, the shortest way through the flesh and round the other organs |
| `signal <jobs>` | what carries a brain's signal (`signals`). `signal signals holds` lets it run through bone |
| `dies <n> <organs>` | it dies when `n` of them are lost: `dies 5 *-brain` |
| `swing <parts> <x, y, z or bend> <least> <most>` | how far a joint turns, in degrees from the sculpted pose. `bend` is the way a `leg` or `arm` already bends, more being tighter |
| `paint <#colour> <parts> up <per mille>` | where it faces up at least so much: moss, dust, snow |
| `paint ... blots <per mille> <mm>`, `bands <axis> <mm apart> <mm wide>`, `ball ...`, `limb ...` | blotches, stripes, a place. The last line that fits wins |
| `kit <key>` ... `end`, then `stamp <kit> <name> <parent> <x y z> [turn <x y z>] [scale <k>]` | lines written once, about their own middle and facing `+z`, and stamped anywhere. In a kit, `%` is the stamp's name and `^` its parent |
| `expect ...` | what must be so; see below |

## Materials and their jobs

A material's job says which of the game's rules it follows:

| Job | What it is to the game |
|---|---|
| `covers`, `pads` | skin, fat: they hold nothing up |
| `moves` | muscle |
| `holds` | bone: shell, horn, tooth, bronze and stone too |
| `signals` | nerve |
| `thinks` | brain, or a gem |
| `pumps`, `breathes`, `digests`, `carries` | heart, lung, gut, artery |
| `sees` | eye: it holds nothing up |

The figures are the game's own (`arms::MATERIALS`): shear is what an edge
or point must overcome, impact is a blunt blow, absorb is the share of a
blow it soaks up (per mille). A man's skin is `20 40 15 50 100`, his flesh
`35 60 30 70 250`, his bone `115 130 40 80 200`; steel plate is
`145 160 70 120 150`. A material of shear yield 80 or more counts as hard
cover.

So a creature with no blood, muscle or skin is one whose file names none.
The giant is bone and gems. The crab has a shell that `holds`, and inside
it only what is soft.

## Moving

`game/client/creature-motion.js` moves any creature by what its file says.
Feet are put down and stay there while the body passes over them; each leg
is worked out from its foot back to the hip (inverse kinematics). A leg or
an arm that is to reach has three parts; a neck may have any number.

| Line | What it does |
|---|---|
| `walk <mm a second> <ms a stride> <lift mm> <per mille of a stride a foot is down> [sideways]` | how it goes |
| `step <feet> <per mille>` | where in the stride those feet come down |
| `holds <item> <part> <x y z> [turn <x y z>]` | a thing from `game/models/creatures/held/`, its grip (its trunk's joint) put there |
| `stance` | the `at 0` lines after it are how it holds itself, walking or standing |
| `attack <key> <ms> <title>` | the `at` lines after it are this attack |

An attack is a handful of moments, joined by curves that do not overshoot.
Whatever a line leaves out starts and ends in the stance:

| Line | At that moment |
|---|---|
| `at <ms> body <x y z> [turn <x y z>]` | the trunk is so far from where it stands. The feet stay planted |
| `at <ms> reach <part> <x y z> [turn <x y z>]` | the joint of a limb's last part (a hand, a claw's palm, a head) is at that place, and the part is turned so from how it was sculpted |
| `at <ms> turn <parts> <x, y, z or bend> <degrees>` | a joint is turned, on top of the rest |
| `at <ms> foot <feet> <x y z>` | a foot is so far from where it stands: up, for a step or a stomp |
| `at <ms> hit <x y z> <mm across>` | the blow lands there. The page puts a person on that spot, and in the game it tries the attack on someone about that far off |

An attack that hurts has one more line under it:

    blow <from ms> <to ms> <part> <edge, point or blunt> <force> <half its thickness, mm> <x y z> <x y z>

Between those moments that part strikes, along the line between the two
places (as sculpted; a point is the second). Force is in the game's own
units of a blow: a heavy sword stroke is 500, a mace's 785, the colossal
sword's 2200. The part must still be on, whole enough and reached by a
nerve; what is cracked away of it takes as much from the blow. An attack
with no `blow` strikes nothing: the first of them is how the creature warns
you off when you come too near. Leave it 400 ms or more before a blow falls,
so it can be seen coming.

Turns are in degrees: roll (`z`) first, then pitch (`x`, up is less than
0), then heading (`y`, to its left is more than 0). Breathing, a swaying
neck, a trailing tail, swinging arms and a head that keeps level come by
themselves, from what the parts are for.

To see what is wrong with a move without looking at it:

    cargo run --release -p duel --example creature -- <file.txt> out.json
    node game/bench/creature-motion.mjs out.json [held.json]

It says how far feet slip, what cannot be reached and by how much, what
goes under the floor, and which part goes into which, and when.

## What the checker looks at

- **One body.** The game drops what hangs by too little (`sever::split`,
  `sever.bridge_min`). Anything it would drop at the first cut is `WRONG`.
  Specks of 12 voxels or fewer are swept off unasked.
- **Wiring.** Every part but the trunk must be reached by the signal of
  something that `thinks`. It says what each one moves.
- **Standing.** Its feet are on the floor and its weight is over them.
- **Joints.** Each is turned to its ends; a limb that goes deep into the
  body is `WRONG`.
- **Size.** Any part over 127 voxels from its joint is more than the game
  can send. A creature has at most 200,000 voxels and 64 parts; a heavy
  blow costs the server more the more of them there are.
- **Cover.** For each thing that thinks or pumps, how much hard matter lies
  over it on its thinnest side, or on how many sides there is none.

What it cannot see: whether the creature looks right, and how a real blow
lands on it.

`expect` lines make a request checkable: `joined`, `wired`, `stands`,
`parts <n>`, `under <voxels>`, `height <least> <most>` (mm), and
`cover <organ> over <mm>` (of hard matter, on nine sides in ten) and
`cover <organ> under <mm>` (on its weakest side). "A weak spot on its forehead" is
`patch soft head ball ...` with `expect cover brain under 10`; "incredibly
tough skin" is the hide's own figures.
