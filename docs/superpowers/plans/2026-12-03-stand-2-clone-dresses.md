# Stand, slice 2: the clone dresses at the start

Design: `docs/superpowers/specs/2026-12-01-armour-stand-design.md`, sections 6
and 7 (slice 2). Branch `stand`.

## Steps

1. **The knob.** `clone.stand` (1000, 0..1000) in `tuning.rs`, next to
   `clone.armour`. The knob counts go 239 → 240 (`tuning.rs` tests,
   `tests/server.rs` `connect_gets_full_state`).
2. **The respawn.** `armour::spawn_suit(r, seed)`: at `clone.stand` 0 the
   roll (`armour::roll(seed)`), exactly as now; above 0 bare. The session's
   spawn uses it. The draw from the session's rolls is unchanged, so the
   strike rolls after it do not move. R already leaves the clone bare and
   refills its stand. Tests: the knob at 0 keeps the roll; at 1000 a new
   clone is bare and its stand full.
3. **The choice** (`dress.js`, new, `window.Dress`, in `page.rs` FILES).
   `Dress.choose(row, style, muscle)`: for each of the ten kinds, the share of
   the player's weapon's blows (light and heavy, the moves the clone's gear
   tries, `Attack.variant`) that get through each suit's piece there
   (`Blade.through`, the player's muscle for the lance). The lightest suit
   that stops it (at most half get through); else the lightest that helps
   (fewer get through than bare, or plate against a blunt head); else none.
   Pure, used by the game and the simulator.
4. **The trip** (`Dress.decide`, a layer between Pace and Gear in main.js).
   At a new clone (its mind reset) and `clone.stand` on: if within the first
   second it is seen bare with pieces hanging, it goes. Each kind it wants
   (its choice, not yet worn, hanging) is taken at that suit's mannequin:
   it walks (runs) to a spot in front of it, faces it, and once
   `Stand.nearest` names that mannequin (the player's reach and facing)
   asks `don 2 <suit> <piece>`. One take at a time: it waits for the
   answer (its worn pieces change) or gives that kind up after a while,
   and spaces its takes under the server's swaps rate. No hold, as at the
   rack. It breaks off for good when the player, seen, swings at it from
   within reach, or when it is struck; it keeps what it has on.
5. **main.js.** The layer wired; the `don` line sent; a `don:` refusal of
   the clone's goes to the console. `clone.stand` read from the tuning frame.
6. **The simulator.** `stand` knob (0 by default, so every row is as
   before; `DUEL_SIM_STAND=1` runs at 1000). The clone's stand from
   `Stand.mannequins()`; `don` modelled as the rack's take is; the detail
   line gives when it dressed, what it wore and whether it broke off.
7. **Tests**, focused: `test/dress.test.mjs` (the choice: sword, mace,
   spear weak and strong, none stops; the trip in a few frames; the break
   off), `armour::tests` (the knob). Then the full suites once.
8. **Docs.** "What was built: slice 2" in the design.
