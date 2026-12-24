# Painted-voxel diorama (experimental, not in the game)

Open `game/diorama/index.html` straight from disk in a browser (WebGL2). It is
a still scene in the game's 20 mm voxels: three dressed bodies from the
cosmetics sandbox (knight in the game's heavy plate, barbarian, hoplite) on a
patch of the ring (its earth floor, ashlar wall, an iron portcullis in a timber
gate), with a bite knocked out of the wall, rubble, a dropped sword and blood.

A split screen compares the game's look today (left) with cheap "painted"
techniques (right), each a toggle:

- colour jitter per voxel, and a tone per stone and plank
- per-material world-space noise (mottling, brushed steel, grain, rust, verdigris)
- corner ambient occlusion, smoothed across each face
- soft (bevelled) voxel edges, in the lighting only
- painted light: soft terminator, warm light, cool shadow
- a painterly screen filter (generalised Kuwahara)
- ink outlines where the depth jumps

Drag to orbit, right-drag or shift-drag to pan, scroll or pinch to zoom, drag
the gold line to move the split. `window.Dio` drives it from the console.

`figures.js` is made by `make-figures.js` from the cosmetics branch's
`game/cosmetics/body.js` and `cosmetics.js` (branch claude/project-thread-kzlgdg).
