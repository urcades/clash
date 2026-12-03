# Stand, slice 3: the clone goes back mid-fight

Design: `docs/superpowers/specs/2026-12-01-armour-stand-design.md`, sections 6
and 7 (slice 3). Branch `stand`. Client only: no server change, no new knob
unless a number needs one.

## Steps

1. **The time, shared.** Gear's "has the time" (getting there at its run and
   the takes, `TAKE_S` each, is quicker than you can come within your reach
   of it there, at the pace you have been seen moving, at least your walk)
   is pulled out into `Gear.there` / `Gear.yours`, used by Gear exactly as
   before and by Dress. "You far off or hurt" is this rule: far off is the
   distance, hurt is the slower pace you are seen moving.
2. **The reasons** (`Dress.decide`, after the start trip, phase `done`):
   - **your weapon**: Dress's choice (the slice 2 rule, from your weapon as it
     reads it) changed since it last looked;
   - **a piece lost**: a kind it wore is now gone from its worn pieces (a
     destroyed piece).
   A reason is held `Gear.SEEN_MS` (10 s), as the rack's. It is a trip only
   when, held, there is something to take: a kind whose choice (among the
   suits it still has: hanging, or worn) differs from what it wears and
   hangs. For a lost piece the choice falls back to the next suit by the
   same rule (the one it had is gone).
3. **The trip back.** Only from the fight (Pace's `fight` mode), not swinging,
   not while its gear is on the way to the rack or has its shield on its back
   (`ctx.regearing`), and only with the time. It takes only those kinds, as
   the start trip takes (the walk, the take, one at a time, the gap), then
   fights again. Break-off as in slice 2: your swing from within your reach
   plus 0.5 m, or a new wound since the trip began; given up after 30 s.
   Starting a trip uses its reasons up.
4. **Rack and stand.** Dress runs before Gear. A stand trip is not begun
   while the gear is on a trip; while it is at the stand its gear waits, so
   the gear sees your weapon change when the stand trip ends and judges the
   rack then. Both wanted at once: the stand first.
5. **main.js.** `dressCtx` gains the clone's trip speed and your seen pace
   (as `gearCtx` has them), its wound count, and `regearing`.
6. **The simulator.** Two scenarios: `standswap` (you take up a mace at 15 s
   and walk to your own stand's side), `standlost` (at 15 s its cuirass and
   helmet are destroyed and you walk off the same way). At stand 0 every
   old row is the same line by line; at 1000 the stand line gives the trips
   back.
7. **Tests** (`dress.test.mjs`): the reasons (weapon → the changed kinds; a
   lost piece → that kind, falling back; nothing changed → no trip), the
   time (Gear's rule: near you no trip, far off a trip), off at 0, the
   gear's trip blocks it, the break-off, the simulator; Gear's own tests
   unchanged.
8. **The design doc**: "13. What was built: slice 3".
