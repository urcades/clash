# First-person view: a clear centre (design)

Owner, 2026-12-08: "There's a relatively common technique in FPS games where
the first person body and the third person body are actually two distinct
models, idk if we need to go this far but we should design some means of
cleverly making the player's first person view less cluttered or obscured by
the player body itself." Backlog: "larger weapons or two handed weapons take
up a lot of the view, especially during above head power strikes. This issue
is exacerbated when the player body is physically larger."

Status: owner chose the clear centre, 2026-12-08; built the same day.

## Today

- First person uses the player's real body. `Camera.hidden` hides the head,
  neck, torso and hips. Arms, hands, fingers, legs and feet are drawn where
  the pose puts them. The held items (SWORD 100, PLAYER_OFF 104,
  PLAYER_GLOVES 102) and the worn shells (SHELL + id) are drawn the same way.
- The eye is the standing eye plus the look-down lean (`Camera.firstPersonEye`).
  Perspective is 90° with near 0.05 m (`main.js`, `cam.fov_deg`).
- So whatever the pose lifts between the eye and the target fills the
  screen: a two-handed overhead strike, a colossal sword at the guard, or a
  big body's thick forearms. The upside is that the blade drawn is exactly
  the blade that cuts, and melee depends on that.

## Rule kept

The change only affects drawing. Simulation, poses, contacts, the aim preview
and the clone are untouched. The player and the clone still run the same code
(owner rule). Third person and overhead don't change.

## Approaches weighed

1. **Clear centre (chosen).** The player's own near parts and items are
   dithered see-through where they cover the middle of the screen close to
   the eye. Truthful and small.
2. **Viewmodel layer.** Arms and items drawn in a second pass with their own
   narrower FOV and offset, then the depth cleared. Tidy, but the blade on
   screen no longer sits where it cuts, and the cut preview and contacts
   would disagree with it.
3. **Separate first-person model.** Its own arms and animations for every
   weapon. The most work, plus the same mismatch as 2.
4. **Camera only.** Pull the eye back or widen the FOV during big swings.
   Cheap, only partly helps, and the camera moves on its own.

## Design

### 1. Upper arms hidden in first person

`Camera.hidden(ids, { firstPerson })` also hides `left-arm` and `right-arm`
(`upper-left-arm`, `upper-right-arm`). They are beside or behind the eye. In a raised strike they
are the slabs at the top corners. Forearms, hands and fingers stay drawn. One
line, playtest first, and keep it only if it reads well.

### 2. The clear centre (a screen-door fade)

The voxel program gets a `uClear` vec4 uniform: centre radius, edge radius,
near distance and strength. It is set only for **the player's own drawables
in first person**: body 1 (with its hidden mask), 100, 104, 102 and their
shells. It is zero for everything else.

In the vertex shader, pass the clip position to the fragment shader. In the
fragment shader, when `uClear.w > 0`:

- `r` = distance of the fragment from the screen centre in NDC, with x
  scaled by the aspect so the clear area is a circle.
- `d` = view depth (clip w).
- `fade = strength × (1 − smoothstep(rIn, rOut, r)) × (1 − smoothstep(near, near + 0.35, d))`.
  It is strongest at the centre and close to the eye. Nothing changes past
  about 0.35 m beyond `near` or outside `rOut`.
- Discard the fragment when `fade > bayer4x4(gl_FragCoord.xy)`. This is
  ordered dithering, so there's no blending, no sorting, and depth still works.

Starting values, as tuning knobs `cam.clear_in`, `cam.clear_out`,
`cam.clear_near` and `cam.clear_strength` (client defaults like
`Camera.DEFAULTS`, sent by the server later if wanted): `rIn 0.18`,
`rOut 0.45`, `near 0.55 m`, `strength 0.75`. Below 1, so the arms never fully
vanish: you always see a ghost of your guard.

### 3. Keep the edge readable

The blade must stay visible at the moment of contact, so the fade is
weaker on what cuts:

- On the held items (100, 104), `strength` is multiplied by 0.5.
- Where the aim preview's highlight glow is drawn (`Render.setHighlight`),
  the glow pass is not faded.

Then the strike's swept edge and the voxels it will take still show
through. The handle and the hands are what clear.

### 4. Scales with the body

The near distance and radii are fixed in view space, so a bigger body's
thicker forearms, which come closer to the eye, are cleared more. That is
what the owner wants. Optional if playtests say so: scale `near` by the
body's height over the standard height.

### 5. Toggle

The `clear_strength` knob at 0 turns it off. Add a lab or settings toggle
only if the owner asks.

## Out of scope

- How hands grip ranged weapons and two-handed holds (separate backlog
  item, "Hands on ranged weapons").
- Aim-down-sights for guns or bows.
- The flail and crossbow threads' code.

## Work

One slice, client only: `camera.js` (upper arms in `hidden`, knob defaults),
`render.js` (the `uClear` uniform, clip-space varying, Bayer discard in the
voxel fragment shader, per-body `clear` in the frame), and `main.js` (mark the
player's drawables with `clear` when `firstPerson`). No new tests. Playtest
an overhead strike with the colossal sword, a two-handed guard, and a large
body. Add the item to docs/BACKLOG.md as done when it merges.
