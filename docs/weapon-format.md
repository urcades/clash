# The weapon file (`clash-weapon 1`)

One plain-text file is one weapon, and it is everything a game on this
engine needs to fight with it: its shape, what each voxel is made of and
for, its hit zones, and how it is held and swung. Nothing derived (weight,
balance, reach, zone extents) is written down; a reader derives them by the
rules below. Read by `game/src/lab.rs`; the game ships the files in
`game/models/weapons/` (listed in `lab::FILES`), and keeps designs saved
from the lab page (`/lab`) in `{data}/lab/`. Designed in
`docs/superpowers/specs/2026-12-07-weapon-lab-design.md`.

## Lines

Blank lines are skipped, and `#` starts a comment to the end of its line.
The first line that is not blank is the magic line; the rest may come in
any order, except that a material or zone must come before a voxel that
names it.

```
clash-weapon 1
name <name>                 letters, digits and -; unique in the game
voxel_mm 20                 the grain; this game's is 20
template <template>         how it is held and swung (below)
material <key> <density> <shear_y> <shear_f> <impact_y> <impact_f> <absorb_pm> <keen_pm> <shatter_pm> <point_pm> <spread_pm>
zone <name> <edged|blunt|piercing> [pointed] [soft] [spikes N] [pierce N] [area N] [reach N]
voxel <x> <y> <z> <material> <fill> <purpose> <zone or -> [rrggbb or -]
```

### Materials

Each material the file uses is given in full, so the file stands alone.
Density is in kg/m³; the rest are the game's units (`arms::ITEM_MATERIALS`
explains each). This game takes a file's material only if its key is one
of its own (steel, iron, wood, leather, padding, obsidian, stone, mail,
cloth, and the weapon metals below) and every number matches; anything else
is refused, for now.

The metals a blade or a head can be made of, softest first: brass, bronze,
iron, steel, high-steel, star-iron, mithril, adamantine, sawatsa (high jade). A harder one bites
deeper into armour, bone and shell, and its edge stays sharp longer; an edge
or a point harder than steel also cuts into a shield's board, and goes on
through one it cuts clean across (`damage::cleave`); a
keener one cuts flesh better; a lighter one lands with less behind it. The
lab's `recast <metal>` changes all of a design's metal at once, and
`recast wood` makes it a practice weapon: thick, with no edge.

### Zones

A zone is how a stretch of the weapon meets what it hits: its contact, and
its flags:

- `pointed`: it ends in a point that pierces on a thrust;
- `soft`: it only ever bruises skin and fat;
- `spikes N`: short piercing points over a blunt blow;
- `pierce N`: per mille of the piercing cost its point pays (under 1000
  goes deeper);
- `area N`: the contact's spread figure (a tuning figure, not a geometric
  area): 45 for edged, 1900 for blunt and piercing unless given;
- `reach N`: how far either side of the weapon's line the zone meets, mm
  (its half thickness), when it should not be read from the voxels (a
  tuning figure too: the game's own weapons keep the reach they had
  before they were voxels, 1..=200).

Zones are listed from the grip outward.

### Voxels

- `x y z`: the voxel's place on the grid. `y` runs along the weapon from
  the pommel to the tip; `x` across its width (the edge's way); `z` across
  its flat.
- `material`: a key given on a `material` line.
- `fill`: how many millimetres of the voxel's 20 mm across the flat (z) are
  material, 1 to 20. A blade one voxel thick is in fact a few millimetres
  thick: give it fill 3 or 4. A solid head is 20.
- `purpose`: `edge` (cuts), `point` (pierces), `face` (a striking surface),
  `plain`, or `grip` (where the hands go).
- `zone`: the zone it is painted with, or `-`.
- colour: six hex digits, or `-` (or nothing) for its material's colour.

### Two parts and a chain (version 2: the flail)

A version 2 file (`clash-weapon 2`) may give a second rigid part, a
head, hung from the first on a chain:

```
part <name>                 the voxels after it are the held part's
part head                   the voxels after it are the head's
chain <name> <x y z> head <x y z> links N length MM <material> <grams per link>
```

The held part is read as any weapon is (its zones, grip, matter). The
head's voxels are in its own grid, and its weight is theirs. The chain
runs from a voxel of the held part to a voxel of the head: `links` links,
`length` mm at full stretch, each link weighing the grams given. A chain
pulls and never pushes. A version 1 file is read as before.
`game/models/weapons/flail.txt` is an example. A file with a head on a
chain takes the `flail` template, and only it does (below).

## What a reader derives

- **The base** (where the business end starts, 0 mm) is the low edge of the
  lowest row holding a voxel painted with a zone.
- **The grip**: every `grip` voxel lies behind the base; the grip runs from
  the lowest grip row's low edge to the base. Its length is `grip_mm`.
- **The length** is the far edge of the farthest row from the base.
- **Every voxel is joined**, through other voxels, to a grip voxel; voxels
  touching at a face, an edge or a corner are joined (a curved blade drawn
  on the grid touches along diagonals).
- **Zones** follow one another: each runs from its own lowest row to the
  next zone's lowest row, the first from the base and the last to the tip.
  Every voxel in front of the base is in the zone of its row; one row may
  not be painted with two zones.
- **A zone's half thickness** is half the thickness across the flat of what
  meets first: an edged zone's `edge` voxels, a piercing zone's `point`
  voxels, when it has them, else all its voxels. Each x, y column of them
  is as thick across the flat as its one voxel's fill, or, with more than
  one, their whole extent along z in voxels. Edges and points take the
  middle column (their usual thickness), anything else the thickest of
  its main material, the one most of its voxels in line with the grip
  (in the grip's x columns) are (a head's breadth, a
  haft's own wood under a head drawn over it); halved and rounded up.
- **Matter**: each voxel weighs 20 × 20 × fill mm³ at its material's
  density. This game makes the voxels of each row, of one material and
  fill, a uniform rod of their joint width, and joins runs of identical rows
  into one rod; the force model weighs and turns those rods (mass, balance,
  turning resistance about the hand), each rod's grams rounded down.

## Templates

A template is an existing weapon whose handling a design borrows: its
hands, speed share, parry window, throw and attack rows. The force model
then scales each blow's force and timing by the design's own matter.

| template | borrows from |
|---|---|
| `sword` | broadsword |
| `great-sword` | zweihander |
| `hafted` | mace |
| `spear` | spear |
| `dagger` | dagger |
| `flail` | mace |

How a weapon is swung follows from its zones, as for every weapon of this
game, and each template takes only its own shape:

- `dagger`: one pointed zone, edged or piercing, the weapon under 400 mm (it
  stabs);
- `spear`: a pointed, piercing last zone with no spikes (spikes make a pick
  head), not a dagger's shape (it thrusts);
- `hafted`: a blunt first zone (the haft) and a head beyond it;
- `flail`: a version 2 file with a head on a chain; its held part a haft
  (a blunt first zone, then the cap the chain hangs from). One hand. The
  keyed swings are the haft's, with the head lagging on its chain; a held
  swing spins the head, and letting go throws it on; there is no stab (the
  thrust jabs the haft). The head's blow is its own mass at its speed, no
  faster than the arm can whirl the whole flail;
- `sword`, `great-sword`: none of those (a blade).

The grip must be at least 80 mm long for a one-handed template and 140 mm
for a two-handed one (`great-sword`, `spear`).

## An example

`game/models/weapons/lab-falchion.txt`: a single-edged blade broadening
toward its tip, on the sword template, about 1.4 kg.
