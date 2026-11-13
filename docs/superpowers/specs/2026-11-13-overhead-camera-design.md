# Overhead camera with hover aiming — design

Date: 2026-11-13. Piece 4 of stage 2B of the voxel duel arena
(`2026-11-12-voxel-duel-arena-design.md`). Builds on `stage-2b2`.

Lines marked **(owner)** are the owner's words or direct answers. Lines marked
**(call)** are the designer's choices the owner has not ruled on; the owner
reads them at approval. Everything else is left to the builder.

## 1. Intent

A third way to play the same duel: a fixed camera looking down on the arena,
the way the Diablo and Baldur's Gate games frame a character, with the mouse
as a visible cursor. It sits alongside first and third person **(owner: "it
should sit alongside")**; nothing about those two views changes.

The owner's original notes: "fixed camera, wasd is relative, controls the
player character in a fixed camera context. direct fps-style aiming isn't
possible, but maybe subtle cursor placement informs where attacks connect";
"depending on where on an enemy's body you hover your mouse, maybe we use the
attack projection to show where the attack will connect".

Why now: it is the last view before the clone starts fighting back, and it
decides how aiming works without a first-person eye.

## 2. Goals, non-goals, anti-goals

Goals
- The same swings, charge, damage, rack and blood as today, played from above.
- Aim by hovering a body part; the character attacks toward it.
- The owner can switch between the three views at any moment, mid-fight.

Non-goals
- No change to the server's strike, damage or weapons. The strike line the
  browser sends keeps its exact layout.
- No auto-walking to a target, no click-to-move, no lock-on.
- No camera rotation or zoom controls for the player (zoom is a tuning value).
- No new swings or animations beyond the torso twist of section 5.
- Eyes and blindness are the next piece, not this one.

Anti-goals
- The overhead view must not become an easier or harder game than first
  person by rule: a swing that would miss, glance or fall short from first
  person with the same body yaw, aim height and distance does the same here.
- The first- and third-person views must not change in feel. The sword's
  pinned fixtures (`sword-paths.json`, `sword-contact.json`,
  `a_sword_strike_is_unchanged`) stay green.

## 3. The view

- **(owner)** Character-to-environment ratio like Diablo or Baldur's Gate.
- **(call)** The camera looks down at 50° below level, from the "south" side
  of the arena, and never rotates: "up" on screen is always the same arena
  direction (−z, the direction yaw 0 faces).
- **(call)** The standing character is about one tenth of the screen height.
  Use a narrow field of view (about 30°) from far back so the picture is
  nearly flat, not a wide lens close in.
- **(call)** The camera follows the player's feet, eased (it lags a quick
  dodge and catches up within about a third of a second), and leans toward
  the cursor by up to about 1 m so more is seen in the facing direction.
- **(call)** Anything between the camera and the player that would hide
  them — the near wall and the rack on it — is not drawn or is faded. The
  camera itself may sit outside the arena walls (the first/third-person
  clamp to the walls does not apply to this view).
- The player's whole body is drawn (nothing hidden as in first person,
  except hands under gloves as today).
- The angle, the distance or scale, the field of view, the follow ease and
  the cursor lean are tuning values in the existing `cam.*` family, sent by
  the server like `cam.down_forward`, so the owner can change them live in
  the panel.

## 4. Switching views

- **(owner)** The overhead view sits alongside first and third person.
- **(call)** `V` cycles first person → third person → overhead → first
  person. The view in use is shown briefly on screen when it changes.
- In overhead the mouse is a visible cursor, so the page lets go of the
  pointer lock on entering it and asks for it again on leaving (on the next
  click, as today). The mouse buttons attack in overhead without the lock.
  The tuning panel behaves as it does now: while it is open, clicks do not
  attack. The cursor's position on the canvas is tracked (it is not today).
- `Input` gains a view field with three values; the existing boolean
  `third` stays true in third person only, so existing readers and tests
  hold.
- Switching mid-swing must not break the swing in flight: it finishes with
  the aim it had.
- Entering overhead, the character keeps the heading it had. Leaving it,
  the first-person look direction is the character's heading, level.

## 5. Moving and facing

- **(owner)** WASD is relative to the screen: W moves up the screen, A left,
  whatever way the character faces. Double-tap dodge and jump work as now,
  in screen directions.
- **(owner)** "the character faces wherever the cursor is aimed, obviously to
  a limit - the torso/body should turn in response to cursor position".
- **(call, after the builder check)** How that limit works: exactly as third
  person works today. The cursor's direction plays the part the camera's
  yaw plays there: the head and waist lead toward it through the existing
  look (`look.yaw`; the waist is limited to ±35° by the rig and the look
  gives it a share of the angle), and the body's own yaw (the root, which
  turns the feet) follows, turn-limited. No new joint, no separate "feet
  yaw", no change to `Attack.path`. The look's share for the waist may be
  raised in overhead if the lead is too faint to read from above, within
  the rig's limit; the builder reports the twist reached.
- **(call)** The body's turn has a speed limit (a tuning value, about 540°/s
  to start): flicking the cursor behind the character takes a moment to
  come round.
- The heading of a swing is the body's yaw (`playerPose.yaw`) at that
  moment, not the cursor's direction — as in third person today, where the
  swing goes along the lagging body yaw. While a swing runs, its own waist
  twist replaces the look's, as now.
- Three yaws are therefore kept apart in overhead: the movement yaw (fixed
  at 0: screen up is −z), the cursor yaw (what the look and the body turn
  toward), and the body yaw (the swing's heading, the rack's facing test,
  where a dropped weapon lands).
- The cursor's place in the arena is where its ray meets the hovered part
  (section 6) or, hovering nothing, the floor.
- Movement speed does not depend on facing (it does not today: one flat
  top speed in every direction).

## 6. Aiming

- **(owner)** Hovering picks a whole body part, not an exact spot ("part
  selection is totally ok"). The part under the cursor is highlighted.
- **(owner)** A click attacks toward the hovered part from where the
  character stands. There is no walking in: "I'd expect my character to
  attack, aiming towards the part being hovered, but obviously unable to
  reach the enemy".
- What can be hovered: the clone's parts, loose pieces on the floor (the
  whole piece counts as one target), and nothing else. The player's own
  body and held weapon are never targets. The rack is not a target (it is
  used with E, section 8).
- **(call)** Because parts are a few pixels wide at this scale, picking is
  forgiving: the part nearest the cursor within a small screen distance
  (about 12 px) is hovered, nearer-to-camera parts winning ties. A part cut
  away is no longer there to hover; its stump is the part it belongs to.
- How a hover becomes a swing: the existing swings are aimed by a heading
  and a pitch (and the aim height they derive). In overhead the heading is
  the torso's (section 5) and the pitch is the one that makes the swing's
  own aim height equal the height of the hovered part's middle (each style
  turns pitch into an aim height by its own rule, e.g. the sword's
  `SLASH_LEVEL + AIM_AHEAD·tan(pitch)` within its limits; the builder
  inverts that rule per style rather than using an eye ray, so there is no
  dependence on the first-person eye or its lean). A part above or below
  the style's limits is aimed at the nearest limit. The
  swing then runs through the existing code unchanged, and the strike sent
  to the server is built exactly as now. No server rule changes.
- **(call)** Hovering nothing (bare floor, or beyond the picking distance):
  the swing goes out level at chest height toward the cursor's floor point.
- **(call)** The swing uses the aim at the moment of the click; while a
  charge is held, the aim follows the hover (as the pitch follows the
  camera today) until release.
- If the clone moves or falls between hover and contact, the swing goes
  where it was aimed; it does not track.

## 7. What the player is shown

- The hovered part is highlighted on the body (an outline or tint that
  reads at 6-pixel widths and respects the voxel look).
- **(call)** Reach: when the held weapon cannot reach the hovered part from
  where the character stands with the swing a click would make now, the
  highlight is dimmer (or a different colour). This uses the existing
  preview (`Cut.preview` / `Cut.landing`): "can reach" means the preview
  finds contact on that body. It is the overhead counterpart of the reticle
  dimming.
- **(owner's earlier note; call on form)** The attack projection: the path
  the blade or point will take is drawn in the world as it is in first
  person today (the reticle's swept line), seen from above, so the player
  sees where the cut comes in from before clicking.
- The first-person reticle at screen centre is not drawn in overhead.
- The hold-E hint at the rack and the blood, paint and pieces look as now.

## 8. Choosing the swing

- **(call)** Left button light, right button heavy, hold to charge, release
  to strike: unchanged.
- **(owner)** The direction modifier is relative to the character, "so it
  more or less maps to existing behavior": the movement being held is turned
  into the character's own frame (forward, back, its left, its right, by
  the torso's facing) and the variant is picked from that exactly as first
  person picks it from W/A/S/D. Moving up the screen while facing down the
  screen is therefore "back".
- **(call)** Diagonals and near-ties resolve to the nearer axis, with a small
  dead band favouring the variant picked last so it does not flicker while
  circling.
- A style with no variant for a direction does what it does today for that
  key (backing away with the sword gives a slash). The dodge-lunge variant
  depends on how recent the dodge was, as now.
- The rack: walk up, see the hint, hold E, as now. Its tests (near enough,
  and facing it) use the player's position and the body's yaw in place of
  the camera's yaw; so does where a dropped weapon lands. The cursor plays
  no part.

## 9. Constraints

- Plain JS, WebGL2, no libraries, no build step; new client files are
  registered in `game/src/page.rs`.
- The only server change expected is new `cam.*` tuning seeds (and the
  format version that goes with them). No floats stored.
- The in-app browser used for checks has no pointer lock; overhead must be
  fully playable without it, and the existing F/G attack keys keep working.
- The pure logic (cursor ray to arena point, part picking, the pitch for a
  target, screen-relative movement to the character's frame, the twist and
  turn limit, the view cycle) lives in functions tested with `node --test`,
  as `Camera` and `Input` are today.
- Frame cost: picking must not make a frame noticeably slower with the
  clone and twenty loose pieces on the floor.

## 10. Left to the builder

- How picking is done (screen-space boxes of the placed parts, a ray
  against part boxes, or an id buffer), provided section 6's forgiveness
  and section 9's cost hold.
- How the highlight and the projection are drawn.
- How the near wall and rack are hidden or faded.
- The exact easing of the camera follow and of the torso twist.
- Names of the new tuning values and their starting numbers, within the
  figures given above.

## 11. Done means

- From a fresh load: `V` twice reaches overhead; the character is about a
  tenth of the screen tall, seen from 50°; WASD moves in screen directions;
  the character turns toward the cursor, torso first.
- Hovering the clone's head, a forearm, a thigh highlights that part; a
  click with the sword in reach cuts that part; out of reach, the highlight
  is dim and the swing falls short.
- Each weapon's style works: the spear thrusts at the hovered part, fists
  punch it, the dagger stabs it, the mace lands its head on it.
- The same strike, made from first person and from overhead with the same
  position, body yaw, pitch, variant and charge, sends the same strike line.
- First and third person behave exactly as before; all existing tests and
  `swing-keys.mjs check` pass.
- The owner plays it on the try-out copy and says how the scale, angle and
  turning feel; those are tuning values, expected to move.
