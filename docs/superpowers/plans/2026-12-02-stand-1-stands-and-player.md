# Stand slice 1: the stands and the player

Design: `docs/superpowers/specs/2026-12-01-armour-stand-design.md`, section 7 slice 1.
Branch `stand`, from a36b6b0.

## What the owner should see

- Four dark mannequins on the −x wall near the player's spawn, one per suit (cloth,
  mail, light plate, heavy plate), each wearing its whole suit; the clone's four
  mirrored on the +x wall.
- Walk up to one and look at a piece (look up or down, left or right): it lights.
  Hold E: it is on you at once, and its place on the mannequin is bare. A piece of
  that kind you wore goes back to its own mannequin, damage and all.
- Look at a bare place whose piece you wear and hold E: it goes back.
- In the overhead camera, each hold takes the next piece down from the top.
- The ` menu's suit buttons and the chooser's suit step refill the stand and take
  that suit's pieces from it: the mannequin of that suit stands empty.
- The clone still spawns in its rolled suit, its pieces taken from its own stand.

## The pieces

1. **A place on the stand.** `Place::Stand { body, suit, piece }`. Format 58.
2. **Pieces made when first worn.** A piece on the stand that was never worn has no
   stored voxels: its voxels are exactly its suit's whole build for that body
   (`armour::build` with `whole(suit)`), so they are made when it is first taken
   (cached per shape and suit). Storing ~20 000 voxels per body at every R would
   cost seconds in every test that resets. A piece put back keeps its stored
   voxels. A piece put back with no voxels left is gone. The browser is sent a
   fresh piece's voxels as any item's (frame 5), made on the server for the wire.
3. **Stand ids.** Stand items get ids from `armour::STAND_FIRST` (1 << 20) up, so
   the ids of the weapons, rolls, debris and respawned items do not move. The
   other allocators look below it (`items::top_id`).
4. **One take** (`armour::don`, `don <body> <suit> <piece>`): a pair goes together;
   a worn piece of that kind goes back to its own place on the same body's stand;
   at an empty place of a piece the body wears, the piece goes back (taking off).
   Only its own stand. `suits` follows what is worn. One transaction, rate-limited
   with the swaps.
5. **Refill.** `armour::dress` refills the body's stand (every piece new, its worn
   armour and stand pieces removed) and then takes the pieces its `suits` row
   names. Every place that wrote a body fresh already calls it; R now calls it for
   the clone too; the first spawn fills both stands.
6. **Wire.** After the `armour` block in the `floor` frame, a `stand` block:
   `<body> <item> <suit> <piece>` per piece hanging.
7. **Browser** (`stand.js`, new): the mannequins' places, their model (post, head,
   shoulders, the hanging pieces' voxels placed by the rest-pose origins), the aim
   (look ray against the mannequin's plane, nearest piece), the overhead rule, the
   line. `main.js` draws them and runs E there before the rack (nearer wins).
8. **Tests.** Rust: refill, take, swap back with damage kept, take off, destroyed
   piece gone, not the other body's stand, the menu dresses from the stand, the
   wire. Client: `stand.js`'s aim and model.
