# Eyes and blindness — design

Date: 2026-11-13. Piece 3 of stage 2B of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`), the last piece of that stage.
Builds on `main` at 045f808 (the overhead camera is in).

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices; the owner said of the whole list "this
seems perfect" but did not rule on each number. Everything else is left to
the builder.

## 1. Intent

Bodies get visible eyes that a weapon can destroy, and losing them ruins the
player's view instead of showing a health bar.

**(owner)** "the main intent for blinding was to basically obscure or blur or
somehow ruin vision for one half of the viewport, to make combat more
difficult. one eye takes out one half of the screen, blinding both eyes means
the whole screen is obscured."

**(owner)** "I wouldn't want the effect to simply be pure black screen, it
should be more interesting, where maybe movement/sounds trigger outlines to
appear, so the look of the game becomes more sonar-like."

**(owner)** "the murk could really be darkened voxels/level, all painted the
same murky color, so there's very little contrast between players/obstacles
and environment".

**(owner)** Blindness matters most when characters are controlled by people.
For a computer-controlled character it should "equate ... to their own
ability to fight": a blind one "would basically be unable to proactively
fight, and would need to either swing around wildly or rely on sounds to
locate other players". The owner is not sure what half-blindness does to
its behaviour.

## 2. Scope of this piece

The clone does not fight yet, so nothing can hurt the player's eyes and the
clone has no fighting behaviour to spoil. Agreed with the owner ("that's
perfect"):

Built now
- Eyes on both bodies, visible, destroyable and able to swell shut.
- The player's ruined view: murk and noise outlines, in all three views.
- Test keys that put the player's own eyes through fine → swollen → gone.
- The clone's eye state shown in its on-screen condition list.

Not built now (recorded for the stage where the clone fights)
- A blind clone cannot start an attack on its own; it swings wildly or turns
  toward the last noise it heard **(owner)**.
- A half-blind clone has a blind side: it notices attacks from that side late
  or not at all, and judges distance worse, so its swings fall short or long
  more often **(call; the owner was unsure)**.
- Real sound. "Noise" in this piece is a list of game events (section 6),
  shaped so audio and the clone's hearing can use the same events later.

Non-goals: healing, bandages, eye protection (helmets, visors), blood running
into an eye, blur or double vision, any change to how the head otherwise
takes damage.

Anti-goals
- Never a flat black screen, and never an effect that hides the HUD's
  condition text, the weapon-swap hint or the tuning panel.
- A player with both eyes fine must see exactly what they see today, in
  every view; the cost of the effect when unused is nothing measurable.
- The sword's pinned strike (`a_sword_strike_is_unchanged`,
  `sword-paths.json`, `sword-contact.json`) stays as it is. Adding eyes to
  the head changes what a head strike carves where the eyes are; that is
  expected and wanted, but the pinned strike must be shown to pass or be
  re-recorded deliberately with the difference explained.

## 3. The eyes on the body

- **(call, after the builder check)** Two new tissues, left eye and right eye
  (the per-body tissue counts are keyed by part and tissue and both eyes
  are in the head, so one tissue could not tell them apart). Each eye is a
  small dark inlay of voxels in the face of the head, on the surface in
  place of the skin there, so the face reads as having eyes when looking at
  the clone in first person, and on both bodies in third person and
  overhead (the player's own head is not drawn in first person).
- Size: one voxel deep. There is about one voxel of tissue between the
  face's skin and the skull at eye height, and room for cells at about
  x = ±1..2 with a one-cell gap between. Start from 2 wide × 2 tall; if
  that reads as goggles, 1 wide × 2 tall or 2 wide × 1 tall is acceptable.
  The builder shows a close screenshot and an overhead one and reports the
  count.
- The orbit: the skull's bone directly behind each eye is opened (those bone
  voxels become fat), so a point that goes in through the eye is not
  stopped by bone and can reach the brain behind it, as the spear was
  described by the owner ("could probably 1hko with a solid thrust to a
  head or gap in armor"). The opening is no wider than the eye. This makes
  the brain reachable by a thrust only through an eye; the builder reports
  what a light and a heavy dagger and spear thrust to the eye do, and what
  a sword cut across the eyes does compared with before.
- Eye is soft: about as easy to cut or pierce as fat.
- An intact eye on the surface is not a wound: the client's rule that tints
  skin sore-red around any exposed non-skin voxel, and any "over crushed"
  look, must exempt intact eyes, so a healthy face looks clean.
- Left and right are the body's own left and right.
- A destroyed eye looks destroyed (the socket shows, with the blood the
  wound rules already give). A crushed eye is drawn crushed like other
  crushed tissue.
- Loose heads keep their eye voxels like any other voxels; a piece has no
  sight.

## 4. Losing an eye

- **(call)** Gone for good: an eye is lost when more than half of its voxels
  are removed or crushed, by any weapon (a cut or stab that reaches it, or a
  blunt blow hard enough to crush it). It stays lost until the arena is
  reset. The threshold is a constant beside the brain's and heart's (views
  cannot read tuning).
- **(owner: "temporary is interesting if isn't too hard to build")**
  **(call on the rule)** Swollen shut: a blunt blow that bruises the skin
  bordering an eye, without destroying the eye, closes that eye for a time
  that grows with the bruise's level, up to about 8 seconds (tunable:
  about 3 s, 5.5 s, 8 s for bruise levels 1, 2, 3). The level is the one the
  blow's momentum gives at that skin, whether or not the stored bruise mark
  rises (a second blow at the same level still restarts the time). A blunt
  blow squarely on the eye that is too weak to crush it shuts it the same
  way, with the level that momentum would give skin. While closed it counts
  as not seeing. It then reopens; the view clears gradually over about the
  last second. Another such blow while closed restarts the time at the
  longer of the two. The bruise itself stays on the skin as bruises do now.
- The server is the authority for both, and the state survives a reload.
  Lost is derived like the other capabilities: two new capability bits per
  body beside grasp, stand, conscious and alive — has its left eye, has its
  right eye (that fills the eight bits; widen the field if that is simpler).
  Shut is separate, because views cannot read the clock: the server stores
  a deadline per (body, eye) in milliseconds of its own clock when the blow
  lands, and sends an `eyes` frame with the remaining milliseconds on
  connect and whenever it changes; the browser counts down from receipt.
  There is no server timer: an expired deadline simply reads as open.
- "Sees with an eye" = has it, it is not shut, and the body is conscious and
  alive. The browser combines the two frames; the clone's condition list
  reads from the same.

## 5. The ruined view

- **(owner)** One eye not seeing ruins the half of the view on that side;
  both ruins all of it.
- **(owner)** In first person it is the matching half of the screen. In
  third person and overhead it is "the character's blind side": a wedge of
  the arena on that side of the character, turning as the character turns.
- **(call)** The wedge: everything on the blind side of the vertical plane
  through the character's head along the direction the head faces. In first
  person that plane is the screen's centre line, so the two rules are the
  same rule. The boundary is soft (a blend a few degrees wide), not a hard
  line.
- **(owner)** The murk: in the ruined region the world is still drawn, but
  every voxel, the floor, the walls, the rack, the clone, its weapon, loose
  pieces, blood, and the player's own body and weapon **(call)** take the
  same dark, colourless murky colour, so shapes barely separate from the
  background. Not flat black: a little of the shading survives, enough that
  something large and close can just be made out. How much is tunable.
- The aiming aids follow the eyes: in the ruined region the hover tint, the
  preview glow on the body and the swing's drawn path are not shown
  **(call)**. Hover picking and the swing itself still work (the player can
  swing blind).
- The HUD text (conditions, swap hint, view label) is never murked.
- A swollen eye's region fades back in as it reopens.

## 6. Noise and outlines

- **(owner)** "movement/sounds trigger outlines to appear, so the look of the
  game becomes more sonar-like."
- **(call)** A noise is a point in the arena with a loudness. It sends out a
  ring along the floor at a fixed speed; anything inside the ruined region
  that the ring reaches shows as a pale outline of its voxel shape, which
  then fades over about a second. Outside the ruined region nothing changes.
- **(call)** What makes noise, with loudness as how far the ring travels.
  The game has no such events today; the browser derives them (a footfall
  from the gait phase crossing a foot's plant, a landed blow from the
  swing's contact point when the `struck` reply arrives, a piece's first
  touch of the floor from its simulation, a body's fall from its posture
  change):
  - a footfall of either body (small, about 2 m; none when standing still)
  - a swing in flight (small) and a blow landing (large, about 8 m; larger
    for blunt weapons and with charge)
  - a piece or a dropped weapon hitting the floor (medium)
  - a body falling (medium)
  - a weapon swapped at the rack (small)
- **(call)** The player's own noise counts: moving and swinging light up what
  is near; standing still and silent shows nothing new.
- The outline respects the voxel look: the silhouette edges of the voxel
  shapes, not a smooth glow.
- Loudness, ring speed, fade time and outline brightness are tuning values.
- The noise list is produced in one place with position, loudness and kind,
  so audio and the clone's hearing can consume it later.

## 7. Trying it

- **(call)** Two test keys, one per eye of the player's own character (the
  builder picks free keys, e.g. `[` and `]`), each cycling that eye: fine →
  swollen shut (the longest time) → gone → fine. They go through the server
  (a new client message naming the eye; "gone" removes that eye's voxels,
  "fine" puts its spawn voxels back and clears the deadline), so what is
  tested is the real path. They are documented as a testing aid.
- Reset (R) restores both bodies' eyes and clears every shut deadline.
- The clone's condition list shows "left eye shut", "right eye lost",
  "blind" (both not seeing) and the like, as it shows "cannot grasp (left)"
  today.

## 8. Constraints

- Server: Rust, fold3; no floats stored; views cannot read tuning or be
  recursive; one transaction per strike. A new tissue changes the voxel
  format and the anatomy, so the format version moves and a saved arena is
  moved aside as before.
- Client: plain JS, WebGL2, no libraries, no build step.
- The murk and outlines are drawn in the existing renderer; with both eyes
  fine the frame is byte-for-byte the old path or costs nothing measurable.
- Works in all three views and through a view change, a reset, a reconnect
  and a window resize.
- The pure parts (which side a point is on, the blend, ring reach at a time,
  outline fade, the shut-time rule) are tested with `node --test` / `cargo
  test` as the rest is.

## 9. Left to the builder

- The exact size, place and colour of the eyes on the sculpted head.
- Eye's material numbers, within "soft, about like fat".
- How shut time is stored and sent.
- How the murk and the outlines are drawn (a shader term per body, a
  post-pass, an edge pass), provided sections 5, 6 and 8 hold.
- Names and starting numbers of the tuning values.
- The test keys' letters.

## 10. Done means

- The clone has visible eyes in all three views, the player in third person
  and overhead.
- A dagger or spear thrust to the clone's eye destroys it and the clone's
  list says so; a punch to the eye that only bruises shuts it for a few
  seconds, then it reopens; a mace blow that crushes it loses it.
- With the test keys: one eye gone murks the matching half of the screen in
  first person and the blind-side wedge in third person and overhead; both
  gone murks everything; a swollen eye clears on its own.
- In the murk, walking shows faint outlines near the feet; landing a blow
  on the clone outlines it and the surroundings for about a second.
- The HUD text stays readable; nothing is ever flat black.
- With both eyes fine, every view looks exactly as before.
- All existing tests pass, or a re-recorded pin is explained.
- The owner plays it and judges the murk's darkness, the outline look and
  the timings; those are tuning values, expected to move.
