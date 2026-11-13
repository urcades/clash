# Stage 2B-1: Severing, Loose Pieces and Blood — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A part cut free of a body leaves it and falls as a loose, damageable piece; wounds bleed drops that paint voxels, floor and walls; the body left behind kneels, drags itself or crumples.

**Architecture:** The server stays the authority: inside the strike's one fold3 transaction it carves every body the blade crosses, walks connectivity, moves free voxels to new piece bodies, records wounds and updates capabilities. A piece is a body that keeps its voxels' part indices and part-local cells, plus the source body's pose frozen at the cut and a rigid transform on top of it, so the existing rig maths places it on both sides. The browser simulates piece motion, drops, paint spread and the clone's posture, and reports resting transforms, the clone's stance and paint back for storage.

**Tech Stack:** Rust (`game/src`, fold3 at `.reference/fold3`), plain JavaScript + WebGL2 (`game/client`, no libraries, no build), `cargo test --workspace`, `node --test game/client/test/`.

**Spec:** `docs/superpowers/specs/2026-11-12-stage-2b1-severing-design.md` (builds on `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`, sections 14–15). Interface digest of the code as it stands: `.superpowers/sdd/2026-11-12-stage-2b1-severing/interface-digest.md` (read its last section, "Assumptions that severing will break").

## Global Constraints

- Branch `stage-2b1`, cut from `stage-2a`. Nothing is pushed.
- No floats stored in fold3: millimetres, milliradians, thousandths, quaternions × 10000.
- Everything a strike does is one `db.write`. Refusals write nothing.
- Never remove and re-insert the same key in one transaction (1.37 s against 4 ms); overwrite.
- Any change to a stored row or key layout bumps `FORMAT_VERSION` (now 10) once per task that changes one.
- Tuning knobs are `tuning::KNOBS` entries in thousandths; update the knob-count tests (25 today).
- Body ids: 1 player, 2 clone, 100 is the browser's own sword; server-made bodies start at 1000.
- Client: no libraries, no build step; a new file is added to `page.rs` `FILES` in dependency order and to the test loader where needed.
- Do not run `cargo fmt` on the workspace. Do not edit `.reference/`.
- Do not change how walking feels: `motion.js` changes are limited to what a missing part or a collapse needs (the owner asked that no more time go into motion polish).
- The server tests rigid parts and the browser draws blended joints; a few centimetres at joints is the accepted tolerance.
- Commit trailers name the model that wrote the commit.

## Review Focus

1. **A cut that removes voxels on a loose piece in flight or at rest** (not only on the clone): the piece's stored rigid transform must be used, and the piece must split again. Test in Task 5.
2. **A limb joined only by skin, fat or a one-voxel thread:** it must come off (Task 4), and a limb joined by real muscle or bone must not.
3. **Reset and reload with pieces, paint, wounds and a dropped sword present:** reset leaves nothing; reload restores everything except blade paint. Tests in Tasks 1, 7, 10.
4. **A strike that frees more pieces than the limit, or paint past the cell limit:** the store stays bounded and nothing panics. Tests in Tasks 5, 10.
5. **Bad client input on the new messages** (`rest`, `stance`, `paint`, multi-target `strike`): unknown body ids, non-finite or huge numbers, a transform for a body that is not a piece, a paint cell outside the arena, a quaternion of zero length. The server refuses or clamps; it never panics. Tests in Tasks 3, 6, 10, 12.

---

### Task 1: Many bodies on the server

**Files:** Modify `game/src/schema.rs`, `game/src/bodies.rs`, `game/src/session.rs`, `game/src/wire.rs`, `game/src/caps.rs`, `game/src/tuning.rs`, `game/tests/server.rs`.

**Interfaces — Produces:**
- `schema.rs`: `pub const FIRST_PIECE: BodyId = 1000;` `pub enum Kind { Body = 0, Piece = 1, Item = 2 }` (repr u8).
- `pub struct PieceRow { kind: Kind, origin: BodyId, born_ms: u64, item: String, frozen: Vec<i32> /* source pose ints, Task 3's layout */, vel: [i32; 6] /* mm/s xyz, mrad/s xyz */, at: [i32; 7] /* pos mm xyz, quat xyzw ×10000 */, rested: bool }`.
- `Arena` gains `pieces: Table<BodyId, PieceRow>` and `next_body: Cell<u32>`.
- `bodies::new_body(tx) -> BodyId` (first call returns 1000; never reuses an id).
- `bodies::remove_piece(tx, id)` removes every row of that body in `bodies`, `pieces`, `voxels`, `ports`, `elements`, `baseline`, `signal`.
- `bodies::reset` also removes every piece and item.
- `wire::pieces(rows) -> String`: text frame `pieces\n` then one line per piece: `<id> <kind> <origin> <born_ms> <item or -> <rested 0|1> <7 at ints> <6 vel ints> <n> <n frozen ints>`.
- Session: on connect, a snapshot frame for every body that has voxels, then `pieces`, then `caps` listing only bodies with no `pieces` row. A forwarder re-reads `pieces` on commit and sends the frame when it differs. Voxel changes for any body are forwarded as today.
- New knob `sever.max_pieces` default 64000.

- [ ] **Step 1: tests first.** `schema`: `new_body_starts_at_1000_and_counts_up`; `bodies`: `reset_removes_pieces` (insert a piece with 3 voxels by hand, `reset`, assert `pieces` empty, no voxel with body ≥ 1000, bodies 1 and 2 at 8614 voxels each); `tests/server.rs`: `a_stored_piece_is_sent_on_connect` (snapshots for bodies 1, 2 and 1000; a `pieces` frame with one line starting `1000 1 2 `; `caps` still two lines). Make `initial()` read snapshots until the `pieces` frame.
- [ ] **Step 2:** run, see them fail.
- [ ] **Step 3:** implement. Bump `FORMAT_VERSION` to 11.
- [ ] **Step 4:** `cargo test --workspace` green.
- [ ] **Step 5:** commit `feat(server): piece bodies, an id allocator, reset clears them`.

### Task 2: Many bodies in the browser

**Files:** Modify `game/client/net.js`, `game/client/main.js`, `game/client/voxels.js`, `game/client/render.js`; create `game/client/pieces.js`, `game/client/test/pieces.test.mjs`; modify `game/src/page.rs`.

**Interfaces — Consumes:** Task 1's frames. **Produces:**
- `Net.decode` handles `pieces` → `{type:"pieces", pieces: Map<id,{kind,origin,bornMs,item,rested,at:[7],vel:[6],frozen:[...]} >}`.
- `window.Pieces = { create(), sync(state, piecesMap, nowMs), transform(piece, out) -> Float32Array(16), list(state) }`: keeps one record per piece: `{id, kind, at (pos metres + unit quat), vel, frozen, rested, live}`.
- `main.js`: a voxel set is created for any body id on snapshot or changes (no more dropping changes for unknown bodies); the draw list is built from the player, the clone, the swords and every piece. A piece's bones are `Rig.matrices` of its frozen pose (Task 3 gives the tilt; until then the 40-int pose), each premultiplied by the piece's transform.
- `voxels.js`: a cut face between two parts is coloured as skin only when the neighbouring part still has a voxel across the joint; otherwise it shows the voxel's own tissue (digest: `voxels.js:119-121`).

- [ ] **Step 1: tests.** `pieces.test.mjs`: `sync_adds_updates_and_removes`; `transform_is_translation_times_rotation` (quat (0,0,0.7071,0.7071), pos (1,2,3): the point (1,0,0) maps to (1,3,3) within 1e-4); `net` test: decode of a two-line `pieces` frame. `voxels` test: `a_joint_face_with_no_neighbour_shows_tissue`.
- [ ] **Step 2–4:** fail, implement, `node --test game/client/test/` green.
- [ ] **Step 5:** commit `feat(client): draw any number of bodies; pieces at their stored transform`.

### Task 3: A tilted root, and strikes that cross several bodies

**Files:** Modify `game/src/pose.rs`, `game/src/rig.rs`, `game/src/wire.rs`, `game/src/strike.rs`, `game/src/schema.rs`, `game/src/session.rs`, `game/tests/fixtures/poses.json` (regenerated), `game/tests/server.rs`, `game/client/rig.js`, `game/client/cut.js`, `game/client/main.js`, client tests.

**Interfaces — Produces:**
- Pose wire and `Pose`: 42 ints: `pos x y z, yaw_mrad, lift_mm, pitch_mrad, roll_mrad`, then 35 angles. Root = translate(pos + (0,lift,0)) · rotY(yaw+π) · rotX(pitch) · rotZ(roll). Both rigs; fixture regenerated with at least two tilted poses. `Rig.matrices(rig, root={pos,yaw,pitch,roll}, a, out)`.
- Strike line: `strike <attacker> <weapon> <attack> <variant> <speed_mm_s> <charge_pm> <span_ms> <n> <6n path ints> <k> ` then k targets, each `<body> A <42 pose ints>` (an articulated body) or `<body> R <7 transform ints>` (a piece; its frozen pose is the server's). `1 ≤ k ≤ 8`.
- `strike::Request { attacker, weapon, attack, variant, speed_mm_s, charge_pm, span_ms: i32, path, targets: Vec<Target> }`, `pub struct Target { body: BodyId, at: Placement }`, `pub enum Placement { Posed(Pose), Rigid([i32; 7]) }`.
- `pose::place_piece(r, body, frozen: &Pose, at: [i32;7]) -> Result<Vec<Placed>>` and `rig::rigid(at) -> [f32;16]` (a zero quaternion is refused).
- Carving runs over the union of all targets' voxels in met order, so momentum carries from one body into the next. `Outcome` gains `left_pm: i64` (thousandths) and `per_body: Vec<(BodyId, left_pm_when_the_blade_last_met_it: i64, stopped_here: bool)>`.
- `Struck` and the `struck` frame are unchanged in layout; `removed`/`crushed` are totals. `schema::Strike.target` becomes `targets: Vec<BodyId>`.
- `span_ms`: the time the path's samples cover; clamped to 1..=2000.

- [ ] **Step 1: tests.** Server: `tilt_matches_the_fixture`; `a_strike_names_several_bodies` (parse); `refusals`: `k = 0`, `k = 9`, a body named twice, a `Rigid` target that is not a piece, a `Posed` target that is a piece, zero quaternion, all refuse with `strike: ` prefix and write nothing; `momentum_carries_into_the_second_body` (two limbs in line: with the first present the second loses fewer voxels than alone, and `per_body[1].1 < per_body[0].1`). Client: rig fixture test with tilt; `Cut.request` builds the new line (assert exact word positions for `span_ms`, `k`, the `A`/`R` tags).
- [ ] **Step 2–4:** fail, implement, both suites green. `FORMAT_VERSION` 12.
- [ ] **Step 5:** commit `feat: poses carry root tilt; a strike can cross several bodies`.

### Task 4: What is still attached

**Files:** Create `game/src/sever.rs`; modify `game/src/lib.rs`, `game/src/tuning.rs`.

**Interfaces — Produces:**
- `pub struct Cell { key: VoxelKey, row: VoxelRow, at: [i32; 3] /* rest body cell */ }`
- `pub struct Split { kept: Vec<usize>, free: Vec<Vec<usize>>, crumbs: Vec<usize>, torn: Vec<usize> }` (indices into the input).
- `pub fn split(cells: &[Cell], anchor: Anchor, bridge_min: u32, crumb_max: u32) -> Split`, `pub enum Anchor { Part(PartIx) /* torso for a body */, Largest /* a piece */ }`.
- Rule: **structural** voxels are every tissue except Skin and Fat, in state Intact (a crushed voxel does not hold). A structural voxel **conducts** only if at least `bridge_min` of its 26 neighbours are structural (so a one-voxel thread does not hold; default 3). Groups are face-connected sets of conducting voxels, across part boundaries by rest body cell. The kept group is the largest one containing a voxel of the anchor part (or the largest of all if none, or for `Largest`). Every other voxel (skin, fat, crushed, non-conducting) joins the group it reaches first by face steps, breadth-first from all groups at once; voxels reaching none are crumbs. A free group with fewer than `crumb_max` voxels in total is crumbs. `torn` is empty for now (reserved).
- Knobs: `sever.bridge_min` 3000, `sever.crumb_max` 6000.

- [ ] **Step 1: tests** on constructed cell sets: `an_uncut_body_is_all_kept` (real clone cells: `free` and `crumbs` empty, `kept.len() == 8614`); `a_forearm_cut_through_is_free` (remove one full cross-section row of the forearm: one free group containing every lower-arm, hand and finger voxel beyond the row); `skin_alone_does_not_hold` (same cut but leave the skin ring: still free); `a_single_muscle_thread_does_not_hold`; `a_three_by_three_muscle_bridge_holds`; `crushed_bone_does_not_hold`; `a_tiny_island_is_crumbs`; `a_piece_splits_from_its_largest_group`; `cost`: the real clone walks in under 20 ms in a release test (`#[ignore]`d timing test that prints the figure).
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(server): the connectivity walk that finds what a cut has freed`.

### Task 5: Pieces come off in the strike

**Files:** Modify `game/src/strike.rs`, `game/src/bodies.rs`, `game/src/caps.rs`, `game/src/schema.rs`, `game/src/tuning.rs`, `game/src/wire.rs`, `game/src/session.rs`, `game/tests/server.rs`.

**Interfaces — Consumes:** Tasks 1, 3, 4. **Produces:**
- After writing effects, for each struck body (clone or piece) with removals: `sever::split`; crumbs are removed (the browser turns removed voxels near a wound into a few extra drops; nothing is stored for them); each free group becomes `bodies::new_body`, its voxels deleted from the source and inserted under the new id with the same part and cell; a `PieceRow { kind: Piece, origin, born_ms: now, frozen: the source's pose ints (a piece's own frozen pose for a piece of a piece), at: the source's transform (identity `[0,0,0, 0,0,0,10000]` for a posed body), vel, rested: false }`.
- Starting velocity: blade velocity = (tip displacement between the two path samples around the first instant that met this body) / (`span_ms`/(n−1)); `vel.lin = blade_velocity × sever.fling/1000 × per_body left_pm / start_pm + outward × sever.push`, clamped in length to `sever.max_speed`; `outward` = unit vector from the source's remaining centroid to the piece's centroid; `vel.ang` = a spin about the horizontal axis perpendicular to `vel.lin`, magnitude `|vel.lin| / max(piece half-extent, 100 mm)` mrad/s scaled by 1000, clamped to 20000.
- Knobs: `sever.fling` 1000, `sever.push_mm_s` 600000, `sever.max_speed_mm_s` 9000000.
- `signal_of`: a part with no remaining voxel on the body has no signal. Signal is recomputed for the source; pieces get no `signal` or `baseline` rows, so they have no capabilities.
- Past `sever.max_pieces`, the oldest rested pieces are removed (`bodies::remove_piece`) in the same transaction; if none are rested, the oldest.
- `struck` frame gains a trailing word list: `struck\n<id> <removed> <crushed> <stopped_pm> <momentum> <absorbed> <p> <p piece ids>`.

- [ ] **Step 1: tests** (reuse `apply_tests` helpers). `a_heavy_through_the_forearm_frees_it`: one piece; its voxels are exactly the clone's former lower-left-arm voxels beyond the cut plus hand and fingers; clone + piece + removed = 8614; clone caps lose `GRASP_LEFT`; the piece has no caps rows; `pieces` row has `origin == 2`, `frozen` equal to the request's pose ints. `a_charged_sweep_flings_further_than_a_click_that_just_gets_through` (`|vel.lin|` strictly greater, both ≤ max). `a_cut_head_means_not_alive`. `a_piece_can_be_cut_again` (strike the piece with a `Rigid` target at its stored `at`: two pieces after). `a_refused_strike_frees_nothing`. `the_piece_limit_holds` (`sever.max_pieces` set to 2000; three severings; `pieces.len() == 2`). End-to-end in `tests/server.rs`: after the strike the client receives changes for body 2, changes for body 1000, a `pieces` frame, a `caps` frame and `struck … 1 1000`.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` 13 if a row changed.
- [ ] **Step 5:** commit `feat(server): a strike frees pieces, with a starting velocity`.

### Task 6: Pieces fall, rest, and can be hit

**Files:** Modify `game/client/pieces.js`, `game/client/main.js`, `game/client/cut.js`, `game/client/movement.js`, tests; `game/src/wire.rs`, `game/src/session.rs`, `game/src/bodies.rs`, `game/tests/server.rs`.

**Interfaces — Produces:**
- `Pieces.step(state, dt, env)`: per live piece: gravity (the `move.sv_gravity` value), integrate position and quaternion, collide a small set of body-frame points (the piece's up to 14 extreme voxel corners, built once from its voxel set) against the floor (y = 0) and the walls (|x|,|z| = 11.6): push out, reflect the contact velocity with restitution 0.25 and friction 0.6, damp spin; sleep when speed < 0.05 m/s and spin < 0.3 rad/s for 0.4 s. `Pieces.release(state, id)` starts a piece moving; until then it stays at its transform.
- A piece is released when the cut that made it is flushed from the reveal queue (so it leaves as the blade passes), or at once if no cut is running.
- Client → server: `rest <id> <7 ints>`; server stores `at`, sets `rested`, refuses unknown ids, non-pieces, zero quaternions, positions outside ±100000 mm. `bodies::set_rest(db, id, at) -> Result<(), String>`.
- Contact test and strike targets: `main.js` tests the blade against the clone and every piece whose bounding sphere is within reach of the predicted path, sends up to 8 targets (nearest first), and the reticle glow covers pieces too. A moving piece is sent at its current transform.
- Walking into a piece: a piece at rest within 0.35 m of the player's feet and below knee height gets a push of the player's velocity × 0.5 and is woken. Pieces never stop the player.
- Player and clone: `env.hits` treats the other body as an upright cylinder of radius 0.25 m, height its current top; the mover slides around it.

- [ ] **Step 1: tests.** `pieces.test.mjs`: `a_dropped_piece_comes_to_rest_on_the_floor` (from 1.3 m, within 3 s, lowest point within 5 mm of y = 0, then `rested`); `a_flung_piece_stays_inside_the_walls`; `spin_and_speed_decay`; `energy_never_grows` over 5 s; `a_walk_nudges_a_resting_piece`. `movement` test: `the_clone_blocks_the_player` (walk straight at it: stops at 0.5 m centre distance; walking at an angle slides past). Server: `rest_is_stored_and_checked` (the five refusals each write nothing).
- [ ] **Step 2–4:** fail, implement, both suites green.
- [ ] **Step 5:** commit `feat: pieces fall and come to rest; they can be hit where they lie`.

### Task 7: Who holds what

**Files:** Modify `game/src/schema.rs`, `game/src/bodies.rs`, `game/src/strike.rs`, `game/src/arms.rs`, `game/src/wire.rs`, `game/src/session.rs`, tests; `game/client/main.js`, `game/client/attack.js` (only to expose the carried pose for another body), `game/client/pieces.js`, tests.

**Interfaces — Produces:**
- `Arena.holds: Table<(BodyId, u8 /* 0 left, 1 right */), String /* weapon id */>`. `ensure_spawned` and `reset` write `(1,1) → "broadsword"` and `(2,1) → "broadsword"`.
- In the strike transaction, after capabilities are known (`caps::read_in`): for each hand of a struck body whose `GRASP_x` is now false, or whose hand part left the body, and that has a `holds` row: remove the row and create an item body: `PieceRow { kind: Item, item: weapon id, origin, frozen: empty, at: zero transform, vel: the hand piece's velocity if the hand left, else `[0,0,0, 0,0,0]`, rested: false }` with no voxels. Its id is appended to the `struck` list.
- `holds` frame: `holds\n<body> <hand> <weapon>\n…`, sent on connect and when it changes.
- Client: the clone carries its sword in the low guard (`Attack` gives the carried arm pose for any body's angle set; the clone never swings). An item body is drawn with `Attack.sword(weapon, voxelMm)` voxels; when it appears the browser places it at the sword's world matrix at that moment (the server's `at` is only filled in by the first `rest`), then it falls like a piece and reports its rest. Items are not strike targets.
- The player's sword hand is recorded but cannot be lost in this stage.

- [ ] **Step 1: tests.** Server: `both_bodies_hold_a_sword_after_spawn_and_reset`; `losing_the_hand_drops_the_sword` (heavy through the right forearm: `holds` has no `(2,1)`; one Item piece with `item == "broadsword"`; `struck` lists two ids); `a_hand_that_cannot_grasp_drops_it` (cut the upper-right-arm nerve/bone without severing: item appears, no Piece); `reset_gives_it_back`. Client: `the_clone_carries_a_sword` (its sword matrix is within 0.02 m of the clone's right hand); `an_item_is_placed_where_the_sword_was`.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1.
- [ ] **Step 5:** commit `feat: the clone carries a sword; a lost hand or grip drops it`.

### Task 8: Wounds

**Files:** Modify `game/src/schema.rs`, `game/src/strike.rs`, `game/src/bodies.rs`, `game/src/wire.rs`, `game/src/session.rs`, `game/src/tuning.rs`; create `game/src/wounds.rs`; tests.

**Interfaces — Produces:**
- `pub struct Wound { part: PartIx, cell: [i16; 3] /* part-local */, out: [i16; 3] /* unit × 1000, part-local */, size: u32, class: u8 /* 0 drip, 1 spurt, 2 spray */, severed: bool, at_ms: u64 }`; `Arena.wounds: Table<(BodyId, u32), Wound>`.
- `wounds::class_of(part) -> u8`: neck 2; torso, hips, upper arms, legs with the wound above the knee split 1; everything else 0.
- In the strike: for each (body, part) where the strike removed blood-carrying tissue (anything but Skin, Fat, Bone, Armor): one wound at the centroid of those removed voxels, `out` = from the part's bone axis toward that centroid (or the blade's travel direction reversed if on the axis), `size` = their count. For each severing: one wound on the source at the centroid of its voxels that faced the piece, `out` toward the piece's centroid, `severed: true`, `size` = the number of facing voxels; and its mirror on the piece.
- At most `blood.max_wounds` (16000) wounds per body: a new wound within 3 cells of an existing one in the same part is merged into it (sizes added, `at_ms` renewed); past the limit the smallest is replaced.
- Voxels moving to a piece take the source's wounds on those parts beyond the cut with them (re-keyed to the piece).
- `wounds` frame: `wounds\n<body> <seq> <part> <3 cell> <3 out> <size> <class> <severed> <at_ms>\n…`, on connect and on change. Reset clears wounds.

- [ ] **Step 1: tests.** `a_neck_slash_that_does_not_sever_makes_a_spray_wound`; `a_severed_forearm_makes_two_wounds` (one on body 2 part lower-left-arm or upper depending on the cut, one on the piece, both `severed`, `out` vectors opposed within 30°); `nearby_wounds_merge`; `the_wound_limit_holds`; `reset_clears_wounds`; frame layout.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1.
- [ ] **Step 5:** commit `feat(server): wounds, with a bleed class by place`.

### Task 9: Blood in the air

**Files:** Create `game/client/blood.js`, `game/client/test/blood.test.mjs`; modify `game/client/net.js`, `game/client/main.js`, `game/client/render.js`, `game/src/page.rs`, `game/src/tuning.rs`.

**Interfaces — Produces:**
- `window.Blood = { create(), wounds(state, map), rate(wound, ageMs, onPiece, knobs) -> drops per second, emit(state, dt, nowMs, placeWound, knobs), step(state, dt, hit) -> landings, drops(state) }`.
- `rate`: `peak = [6, 40, 120][class] × min(1, size/12) × blood.rate/1000`; it falls exponentially with a time constant of `blood.fade_ms` (6000) to a floor of `blood.drip` (1.5 drops/s) on a body; on a piece it falls to zero over `blood.piece_dry_ms` (4000). Spurt and spray pulse: multiplied by `0.35 + 0.65 × max(0, sin(2π × age × 1.2 Hz))`.
- A drop: a red cube of half a voxel, launched from the wound's world position along its world `out` with speed `[0.4, 2.2, 5.0][class]` m/s × the pulse, spread half-angle `[10°, 14°, 22°][class]`, plus the body's own velocity; gravity; removed when it lands or after 3 s. At most `blood.max_drops` (800) live; past it the oldest go.
- `step` calls `hit(p0, p1) -> {kind:"floor"|"wall"|"body", …} | null` (main supplies it: floor y = 0, walls, and a coarse test against each drawn body's voxels using the rigid placement already kept for cuts) and returns the landings for Task 11 to paint.
- Drops are drawn as one more instanced body (unlit red, voxel scale 0.5).
- Knobs: `blood.rate` 1000, `blood.fade_ms` 6000000, `blood.piece_dry_ms` 4000000, `blood.drip` 1500, `blood.max_drops` 800000.

- [ ] **Step 1: tests.** `a_spray_starts_higher_than_a_spurt_than_a_drip`; `rate_falls_to_the_drip_floor_on_a_body_and_to_zero_on_a_piece`; `spray_pulses`; `drops_fall_and_land_on_the_floor` (landing y within 1 mm of 0); `a_spray_reaches_further_than_a_drip` (mean landing distance from a neck-height wound: spray > 1.0 m, drip < 0.3 m); `the_drop_cap_holds`; `emission_is_deterministic_with_a_seeded_generator`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): wounds bleed drops; a neck sprays, an arm spurts, a hand drips`.

### Task 10: Paint that is kept

**Files:** Modify `game/src/schema.rs`, `game/src/bodies.rs`, `game/src/strike.rs`, `game/src/wire.rs`, `game/src/session.rs`, `game/src/tuning.rs`; create `game/src/paint.rs`; tests.

**Interfaces — Produces:**
- `Arena.paint_body: Table<VoxelKey, u8 /* 1..=3 */>`, `Arena.paint_arena: Table<(u8 /* 0 floor, 1 +x wall, 2 −x, 3 +z, 4 −z */, i16, i16), u8>`. Arena cells are 20 mm: floor `(u,v) = (floor(x/20), floor(z/20))` in −600..600; walls `(along, up)` with up in 0..200.
- Client → server: `paint <m> ` then m entries, each `b <body> <part> <x> <y> <z> <s>` or `a <surface> <u> <v> <s>`; `m ≤ 256`; at most 20 `paint` messages per second per connection (extra ones are refused with `paint: slow down`).
- `paint::apply(db, entries, now_ms) -> Result<u32 /* stored */, String>`: a body entry is kept only if that voxel exists (any body, so spray can land on the player too); an arena entry only if inside the ranges; strength is `max(old, min(s, 3))`. Entries that fail are skipped, not errors. Past `blood.max_cells` (60000) arena rows, new arena cells are skipped.
- A removed voxel's paint row is removed in the strike; a voxel moving to a piece carries its paint.
- Server → client: on connect, binary frame kind 3 `paint`: `count u32`, then per entry `tag u8 (0 body, 1 arena)`, body `u32 body, u8 part, i8 x, i8 y, i8 z, u8 s` or arena `u8 surface, i16 u, i16 v, u8 s`. Not forwarded during play (one viewer).
- Reset clears both tables.

- [ ] **Step 1: tests.** `paint_is_stored_and_only_grows`; `paint_on_a_missing_voxel_is_skipped`; `arena_cells_outside_the_arena_are_skipped`; `the_cell_limit_holds`; `too_many_messages_are_refused`; `a_removed_voxel_loses_its_paint`; `a_moved_voxel_keeps_its_paint`; `reset_clears_paint`; `paint_is_sent_on_connect` (frame bytes); malformed lines (`m` wrong, non-numbers, `m = 257`) refuse with `paint: ` and write nothing.
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1.
- [ ] **Step 5:** commit `feat(server): paint on voxels and on the arena, bounded and kept`.

### Task 11: Paint you can see

**Files:** Create `game/client/paint.js`, `game/client/test/paint.test.mjs`; modify `game/client/render.js`, `game/client/voxels.js`, `game/client/main.js`, `game/client/net.js`, `game/src/page.rs`.

**Interfaces — Consumes:** Task 9's landings, Task 10's messages. **Produces:**
- `window.Paint = { create(), land(state, landing), step(state, dt, bodies, knobs) -> {body:[…], arena:[…]} /* newly painted, to send */, load(state, entries), clear(state), bodyLevel(state, body, key), tint(rgb, level) }`.
- Floor and walls: one R8 texture per surface (1200×1200 floor, 1200×200 walls), updated with `texSubImage2D` for changed cells only; the arena shader mixes toward blood red `(0.42, 0.03, 0.04)` by `[0, 0.45, 0.75, 1.0][level]`, sampled with nearest filtering so cells stay square.
- Bodies: a painted voxel's instance colour is tinted in place in the body's colour buffer (`bufferSubData` on the changed instances; use the key → instance map). Paint must not mark the set dirty or trigger `Voxels.exposed`.
- Running: every 80 ms, a body voxel at level ≥ 2 that has a surface voxel below it (world down, by the body's current placement) with a lower level raises that one by one and, one time in three, drops itself by one (never below 1). A streak therefore thins as it goes.
- Pools: each floor landing adds to a per-cell amount; a cell at level 3 that receives more passes it to its lowest-level 4-neighbour. No pool logic on walls beyond one step down per 200 ms from level 3.
- The blade: instances of the player's sword within the length that was inside flesh during a cut are tinted; browser only; cleared on reset and reload.
- Discoloured skin: in `Voxels.exposed`, a Skin voxel within 3 cells (Chebyshev) of a removed-neighbour face of non-skin tissue of its own body is mixed toward `(0.45, 0.10, 0.10)` by `[0.6, 0.4, 0.2]` for distance 1, 2, 3.
- Sending: newly painted spots are batched into `paint` messages, at most 256 entries and 10 messages a second; the rest wait.

- [ ] **Step 1: tests.** `a_landing_paints_its_cell`; `more_blood_raises_the_level_to_three_and_no_further`; `a_streak_runs_down_and_thins` (start: one level-3 voxel at the top of a 10-voxel column; after 2 s at least 5 below are painted and levels do not increase downward); `a_pool_spreads_only_when_full`; `batches_are_at_most_256_and_ten_a_second`; `load_then_clear`; `skin_near_a_cut_is_discoloured_and_far_skin_is_not`.
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): blood paints voxels, floor, walls and the blade`.

### Task 12: The clone has a place, faces you, and backs off

**Files:** Modify `game/src/schema.rs`, `game/src/bodies.rs`, `game/src/wire.rs`, `game/src/session.rs`, `game/src/tuning.rs`, tests; `game/client/main.js`, `game/client/net.js`; create `game/client/clone.js`, `game/client/test/clone.test.mjs`; `game/src/page.rs`.

**Interfaces — Produces:**
- `Arena.stance: Table<BodyId, Stance>`, `pub struct Stance { pos_mm: [i32;3], yaw_mrad: i32, pitch_mrad: i32, roll_mrad: i32, posture: u8 /* 0 standing, 1 kneeling, 2 sitting, 3 dragging, 4 crumpled */ }`. Client → server `stance <body> <6 ints> <posture>` (only body 2 is accepted in this stage; values checked as poses are; at most 5 a second). Sent on connect as `stance\n<body> …`. Reset removes it (the clone returns to `[0,0,4]`, facing the player's spawn).
- `window.Clone = { create(), step(state, dt, player, caps, knobs, env) -> {pos, yaw, speed}, posture(caps, parts) -> 0..4 }`: turns toward the player at up to 180°/s (60°/s kneeling or lower; not at all when crumpled); when the player is within `clone.evade_range` (1.8 m) it moves directly away at the posture's speed: standing 1.6 m/s, kneeling 0.45, sitting 0.3, dragging 0.2, crumpled 0; it stops 0.6 m from a wall and slides along it. `clone.evade` 0 turns moving and turning off.
- `posture`: crumpled if not alive or not conscious; else by legs: both stand → 0; one leg lost below the knee or cannot stand → 1; one leg lost above the knee → 2; neither leg usable → 3. "Lost above/below the knee" comes from which leg voxels remain (the shin bone's share), computed in the browser from the clone's voxel set.
- The clone's root feeds `Motion.step`/`Motion.angles` as the player's does, so it walks with the existing gait when standing.
- The browser sends `stance` when the clone has been still for 0.5 s or its posture changes; on load it starts from the stored stance, already in that posture.
- Knobs: `clone.evade` 1000, `clone.evade_range_mm` 1800000.

- [ ] **Step 1: tests.** Server: `stance_is_stored_checked_and_reset` (refusals: body 1, unknown body, posture 5, position out of range, 6th message within a second). Client: `it_turns_to_face_the_player`; `it_backs_away_inside_the_range_and_not_outside`; `it_does_not_walk_through_a_wall`; `evade_off_stands_still`; `posture_from_caps_and_legs` (table of 8 cases).
- [ ] **Step 2–4:** fail, implement, green. `FORMAT_VERSION` +1.
- [ ] **Step 5:** commit `feat: the clone faces you and edges away; its place is kept`.

### Task 13: Kneeling, dragging, crumpling

**Files:** Modify `game/client/motion.js`, `game/client/main.js`, `game/client/clone.js`, `game/client/cut.js`; create `game/client/test/posture.test.mjs`.

**Interfaces — Consumes:** Task 3's tilt, Task 12's posture. **Produces:**
- `Motion.posture(rig, s, target /* 0..4 */, dt) ` drives a blend `s.posture = {from, to, u}` over 1.0 s (the stumble), and `Motion.angles` composes the pose for each posture; `Motion.root(s) -> {lift, pitch, roll}` gives the root's height and tilt for `Rig.matrices` and for the strike's pose.
- Supports: for the current body the candidates are each foot (if its leg stands), each knee (if the shin is gone or the leg cannot stand but the thigh remains), each thigh stump end, each hand (if that arm works). Kneeling: the stump knee or lame knee and the good foot or knee on the floor, torso upright, leaning ≤ 15° toward the missing side. Sitting: the remaining knee and both hands (or one) on the floor, torso pitched forward 35–50°. Dragging: lying forward (pitch 80–90°), hands ahead. Each uses the existing two-bone IK to put its supports on the floor; `lift` is set so the lowest support touches (the existing `support` idea, extended to stumps and hands and to a tilted root).
- Shuffling: while moving in posture 1–3 the supports step in turn using the walker's foot-target method with the posture's own stride (0.18 m kneeling, 0.12 m sitting, hand-over-hand 0.25 m dragging). No new gait tuning beyond these three strides.
- The stumble: from standing, the root tips toward the missing side (roll up to 20°) while it lowers, then rights itself into the posture; legs follow by IK. One second, eased.
- Crumple: over 1.0 s the joints go slack (the existing `slacken`), the root lowers and tilts to one of three lying poses (forward, back, onto the side) chosen by the direction of the last absorbed blow (`Cut.flinch`'s direction); then it is still. The lying root (lift, pitch, roll) is what the strike sends, so the server hit-tests the body where it lies.
- The player's body is unaffected in this stage.

- [ ] **Step 1: tests.** `each_posture_puts_its_supports_on_the_floor` (for postures 1–3 and each side: every chosen support point within 15 mm of y = 0, no body point below −15 mm, joints inside limits without `Rig.clamp`); `the_stumble_is_continuous` (no joint moves more than 25° and the root no more than 60 mm in any 1/60 s through the blend); `a_crumpled_body_lies_flat` (highest point below 0.45 m, nothing below −15 mm, root tilt ≥ 70°); `crumple_direction_follows_the_blow`; `shuffling_moves_the_body_and_keeps_a_support_planted` (a planted support slides < 30 mm while planted); `the_pose_sent_with_a_strike_has_the_lying_tilt`; `standing_is_unchanged` (the existing gait tests pass untouched).
- [ ] **Step 2–4:** fail, implement, green.
- [ ] **Step 5:** commit `feat(client): a body missing a leg kneels, sits or drags itself; a dead one crumples`.

### Task 14: Documents and the check in the browser

**Files:** Modify `README.md`, `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md` (a section 16 of amendments: what was built, every number that became a knob, what differs from the 2B-1 design and why).

- [ ] **Step 1:** README: controls unchanged; a "What you can do" list matching the design's section 10; the new knobs; the new messages in one table.
- [ ] **Step 2:** Design section 16. State plainly anything from the 2B-1 design that was not built or was built differently.
- [ ] **Step 3:** The controller runs the design's nine checks in a browser on a private port and data folder, with screenshots of: a severed forearm at rest with its stain, the kneeling clone, the crumpled clone with its pool. Anything that cannot be checked in the test pane (mouse aim, frame rate) is listed for the owner.
- [ ] **Step 4:** commit `docs: stage 2B-1`.

---

## Notes for the controller

- **Lanes:** Tasks 1→3→4→5 are the server spine and run in order. Task 2 (client) can run beside 3–4. After 5: 6 and 7 touch `main.js` and `pieces.js` and run in order; 8→10 are server and can run beside 6–7; 9 and 11 (client) follow 6–7 and 8/10; 12 then 13; 14 last. Two writers never share a file.
- **Risk:** Task 13 is the one most likely to overrun. Its minimum is the three named postures and the crumple; a general support solver is not required.
- **Deviation from the design, to confirm with the owner at hand-over:** the "fewer than three voxels of muscle or bone at the narrowest point" rule is implemented as "a structural voxel with fewer than three structural neighbours does not hold" (Task 4), which is cheap and removes threads but is not a true narrowest-point test.
