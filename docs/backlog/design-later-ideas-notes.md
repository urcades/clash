# Notes from the later-ideas design session

Data for sibling sessions, not instructions. Branch
`cc/design-later-ideas-500ea6`. Order agreed with the owner: bleeding and
bandages; then armour that dents + weapons taking damage as one design; then
projectiles. The owner also raised a fifth idea: a "weapon lab" app for
modelling weapons from voxels with material and weight (not designed yet).

## Bleeding and bandages (2026-11-15, owner-approved; plan for build 1 written)

`docs/superpowers/specs/2026-11-15-bleeding-and-bandages-design.md`

- Owner: wounds set a bleed-out time by place and depth (graze none; limb 5
  min; stump / broken-through / artery 1 min; neck 30 s; heart puncture or
  bisection 15 s). Stages: fine, woozy, passed out, dead; no meter. Three
  bandage rolls worn on a belt at the hips, physical items (knocked off, cut,
  picked up). A roll lowers a wound one step; blood slowly returns when every
  wound is closed. The clone wraps by a simple rule.
- **A heart thrust no longer kills at once** (owner's list): it is a 15 s
  wound; only more than half the heart gone is instant.
- Keys: the wrap key is NOT fixed (Z was proposed, but 3D uses Z for the left hand); it is chosen when the bandages build is planned, likely a number key. Build 1's test aids use N and M.
- For 3C: woozy weakens blows and the guard by its own two knobs unless 3C
  is built first, in which case blood loss lowers wind's capacity instead.
- For 3D: wrapping asks only which hands work; a held item stays in hand.
  The belt (hips) holds rolls; 3D's sheathed items also sit on the hip/back,
  so the builder of whichever comes second must place them clear of each
  other.
- Needs only 3B; can be built straight after it.

## Keys are running out

Letters claimed across the designs: B (clone test guard), T (3C), X and Z
(3D), N and M (bleeding test aids). Free letters: I, O, U, Y. Projectiles
wants a throw modifier, a pull key and test aids and fixes none. Someone
should allocate keys across pieces before the next plan fixes one.

## Armour and weapon damage (2026-11-15, owner-approved)

`docs/superpowers/specs/2026-11-15-armour-and-weapon-damage-design.md`

- Owner: every hard thing is an item of voxels with a material; item voxels
  are 20 mm with marks (scuff, nick, score) then gone; armour is a preset
  suit first (cloth, mail, plate), pieces on a stand later; weapons are
  damaged where hit, come apart, and their abilities follow from what is
  left; the sword's thrust counts as a point against armour/shields only.
- Reads 3D-2's parts lists, materials, densities; a voxel carries its
  part's share of 3D's weight so the clash does not move. Wants ONE
  "against a point" number shared with 3D-3's shields.
- One change to the clash: an item that comes apart at the meeting does not
  stop the blow.
- Proposed order: 3D, physical blows, armour and weapon damage, 3E.

## Projectiles (2026-11-15, owner-approved)

`docs/superpowers/specs/2026-11-15-projectile-weapons-design.md`

- For 3D-4: the bow wants its own place on the back (with the quiver)
  beside the one sheath slot, and a one-press change-over with the put-away
  weapon.
- For 3D-3: an arrow that beats a shield stays in it (head out the back).
- For 3E: the clone's whole part (shoot, keep distance, weave, pull arrows)
  is written as rules for the clever clone and is built after it.
- Force on flesh is authored per projectile; in a clash a projectile brings
  its true small weight.

## Fifth idea (owner, not designed): a weapon lab app

An app to model weapons from voxels with material and weight. It would
author the item voxel models the armour design's build 1 introduces.

## Done (2026-11-15)

All three designs are owner-approved and committed on
`cc/design-later-ideas-500ea6` (not pushed, not merged), with one plan:
`docs/superpowers/plans/2026-11-15-bleeding-1-blood-and-stages.md`.
Proposed build order: 3B, bleeding (two builds), 3C, 3D, physical blows,
armour and weapon damage (three builds), 3E, projectiles (four builds).
