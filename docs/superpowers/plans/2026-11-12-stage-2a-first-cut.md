# Stage 2A: The First Cut Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The player swings a broadsword at the standing clone; the server carves the clone's voxels along the blade's path, spending momentum by tissue; what the body can still do is derived from the voxels that are left; one key resets both bodies.

**Architecture:** The browser plays the swing and, at first contact, sends the target's pose (joint angles) and the blade's remaining path. The server reproduces the target's rigid bones in Rust, finds the voxels the blade meets in order, spends momentum per voxel using material rows, and commits removals, crushes, the nerve signal and a strike event in one fold3 transaction. Capabilities are fold3 views over that state. The browser reveals the cut in step with the swing and stops the blade where the server says it stopped.

**Tech Stack:** Rust 2024, fold3 (path `.reference/fold3`), no other crates. Browser: plain JavaScript, WebGL2, no libraries. Node 26 for client tests.

**Spec:** `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`, sections 5, 6, 8 and 14. This plan covers the first half of build-order stage 2. Severing, loose pieces and the other five weapons are stage 2B, planned after this is played.

**Existing code:** exact current signatures, wire formats and conventions are in `.superpowers/sdd/2026-11-12-stage-1-arena-and-body/interface-digest.md` (git-ignored, on this machine). Read the sections for the files a task touches before starting it. Where this plan and the digest disagree about existing code, the code wins; say so in the report.

## Global Constraints

- No third-party crates. No JavaScript libraries or build step. fold3 is the path dependency `../.reference/fold3`.
- fold3 stores no floats. Stored lengths are millimetres, angles are centidegrees, ratios are per mille, tuning values are thousandths. Floats are fine in computation.
- Voxels are the truth. No table stores integrity or hit points. A strike changes voxels; everything else is derived.
- A strike is resolved in **one** fold3 transaction.
- The server sees 16 rigid parts plus a shin bone per leg (18 bones). Its hit tests are rigid; the browser's blended joints may differ by a few centimetres. That is the accepted tolerance.
- `movement.js` physics does not change. Its yaw convention is canonical: yaw 0 faces −z, forward = [−sin yaw, 0, −cos yaw], positive yaw turns left.
- Body frame: millimetres on the server, metres in the browser rig; y up; **+x is the body's left**; +z is its front. Body ids: 1 player, 2 clone. Part indices and bone indices 0..15 follow `anatomy::PARTS`; bones 16 and 17 are the left and right shins; the right hand is 10.
- Any change to a stored row type, key type or table set bumps `schema::FORMAT_VERSION` by one (once per task that changes storage).
- Format only the files you change (`rustfmt <file>`), never `cargo fmt` on the workspace. Commit with explicit paths.
- Commit trailers name the model that wrote the commit.

## Review Focus

1. **A malformed or hostile strike message** (non-numbers, wrong counts, 10,000 samples, angles far outside joint limits, coordinates kilometres away): the server refuses or clamps it, replies with an `error` frame, changes nothing, and keeps serving. (Tests in Tasks 2 and 6.)
2. **A swing that touches nothing:** no voxels change, no panic, the reply says so, and the browser's swing completes normally. (Tests in Tasks 4, 6 and 9.)
3. **A strike on a body that was just reset, or two strikes at once from two tabs:** each transaction sees a consistent body; the second sees the first's removals; nothing is removed twice. (Test in Task 6.)
4. **Voxels the server removed that the blade did not visibly pass** (because joints are drawn blended): they still disappear by the end of the swing; none stay on screen after the server removed them. (Test in Task 9.)
5. **Reset in the middle of a swing or a pending reveal:** the browser drops the pending cut and shows whole bodies; no stale removals are applied to the new body. (Test in Task 9.)

---

## File Structure

```
game/src/schema.rs        + materials, weapons, attacks, strikes, signal; capability views
game/src/arms.rs          new: seed rows for materials, the broadsword and its attacks; arms_json()
game/src/rig.rs           new: joint table, knee rule, bone matrices from a pose (port of client rig.js)
game/src/pose.rs          new: Pose type, wire parsing, clamping; world position of every voxel of a body
game/src/strike.rs        new: resolve() pure carve; apply() the transaction; signal flood
game/src/caps.rs          new: capability bits and how they are read
game/src/tuning.rs        + strike.* knobs
game/src/wire.rs          + strike / reset client messages; struck, arms, caps frames
game/src/session.rs       + dispatch, caps forwarder
game/src/bodies.rs        + reset()
game/tests/fixtures/poses.json   golden bone matrices shared by Rust and JS tests
game/client/attack.js     new: variants, timeline, arm pose overrides, blade placement (global Attack)
game/client/cut.js        new: contact test, path prediction, strike message, reveal queue (global Cut)
game/client/hud.js        new: reticle and condition list (global Hud)
game/client/input.js      + mouse buttons, R
game/client/net.js        + arms, struck, caps
game/client/render.js     + drawing a one-bone weapon body, 2D overlay hook
game/client/main.js       wiring
game/src/page.rs          + the three new client files in the concatenation
```

---

### Task 1: Storage for materials, weapons, attacks, strikes and signal

**Files:**
- Modify: `game/src/schema.rs`, `game/src/tuning.rs`, `game/src/lib.rs`
- Create: `game/src/arms.rs`
- Test: inline tests; update `game/tests/server.rs` where it counts tuning lines

**Interfaces:**
- Produces (row types derive the same set as existing rows, including `Codec`):

```rust
// schema.rs
pub struct Material { pub shear_y: i32, pub shear_f: i32, pub impact_y: i32, pub impact_f: i32, pub absorb_pm: i32 }
#[repr(u8)] pub enum Contact { Edged, Blunt, Piercing }
pub struct Weapon { pub contact: Contact, pub grip_mm: i32, pub blade_mm: i32, pub half_thickness_mm: i32, pub contact_area: i32 }
pub struct Attack { pub base_momentum: i32, pub windup_ms: i32, pub active_ms: i32, pub recover_ms: i32 }
pub struct Strike { pub attacker: BodyId, pub target: BodyId, pub weapon: String, pub attack: String, pub variant: String,
                    pub speed_mm_s: i32, pub momentum: i32, pub removed: u32, pub crushed: u32, pub stopped_pm: i32, pub at_ms: u64 }
// stopped_pm: -1 when the blade was not stopped, else the fraction of the path at which it stopped, per mille

// added to Arena
pub materials: Table<Tissue, Material>,
pub weapons:   Table<String, Weapon>,
pub attacks:   Table<(String, String), Attack>,        // (weapon, attack)
pub strikes:   Events<Strike>,                         // retain the last 256
pub signal:    Table<(BodyId, PartIx), bool>,          // does this part's nerve still reach the brain

// arms.rs
pub fn seed(db: &Db<Arena>) -> fold3::Result<()>;      // writes rows that are missing; never overwrites
pub fn arms_json(r: &ArenaRead<'_>) -> fold3::Result<paperdoll::Json>;   // {"weapons":{id:{...}},"attacks":{"weapon/attack":{...}}}
```

Seed values. Materials are the viewer demo's (`.reference/paperdoll-viewer/src/sample-document.ts`, `TISSUE_MATERIALS`), `absorb` × 1000:

| tissue | shear_y | shear_f | impact_y | impact_f | absorb_pm |
|---|---|---|---|---|---|
| Skin | 20 | 40 | 15 | 50 | 100 |
| Fat | 25 | 45 | 20 | 60 | 350 |
| Muscle | 35 | 60 | 30 | 70 | 250 |
| Bone | 115 | 130 | 40 | 80 | 200 |
| Nerve | 30 | 30 | 45 | 40 | 50 |
| Brain, Heart, Lung, Gut | 15 | 30 | 20 | 60 | 150 |
| Armor | 145 | 160 | 70 | 120 | 150 |

Weapon `broadsword`: `Edged`, grip 120, blade 900, half thickness 10, contact area 45. Attacks: `broadsword/light` momentum 90, windup 180, active 160, recover 260; `broadsword/heavy` momentum 150, windup 420, active 200, recover 480.

New tuning knobs (thousandths; default / min / max):

| key | default | min | max |
|---|---|---|---|
| `strike.cut_cost` | 20 | 0 | 1000 |
| `strike.crush_cost` | 20 | 0 | 1000 |
| `strike.speed_gain` | 5000 | 0 | 50000 |
| `strike.floor` | 8000 | 0 | 100000 |
| `strike.hit_pause_ms` | 60000 | 0 | 500000 |

`main.rs` calls `arms::seed` after `ensure_spawned`. `schema::memory()` users in tests call `arms::seed` where they need rows.

- [ ] **Step 1: Write failing tests.**
  - `seed_writes_every_material`: after `seed`, `materials` has a row for all ten tissues and `Bone` is `{115,130,40,80,200}`.
  - `seed_is_idempotent_and_keeps_edits`: change the broadsword's `blade_mm` to 700, seed again, it is still 700.
  - `arms_json_lists_the_broadsword`: the JSON has `weapons.broadsword.blade_mm == 900` and `attacks["broadsword/heavy"].base_momentum == 150`.
  - `strikes_keep_the_last_256`: pushing 300 strikes leaves 256.
  - `strike_knobs_have_defaults`: `effective` has 21 entries and `strike.cut_cost` is 20; update the tests that assert 16.
  - `format_version_was_bumped`: `FORMAT_VERSION` is 6.
- [ ] **Step 2: Run** `cargo test -p duel` — expected: fails to compile.
- [ ] **Step 3: Implement.** See `.reference/fold3/tests/shop.rs` for `Events` and `Retain::Count`.
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Commit** (`feat(game): materials, weapons, attacks, strikes and signal tables`)

---

### Task 2: Rust port of the rig, and the pose type

A faithful port of the browser's joint maths (`game/client/rig.js`; digest section 4.3) so the server can place a body's voxels from a pose.

**Files:**
- Create: `game/src/rig.rs`, `game/src/pose.rs`, `game/tests/fixtures/poses.json`
- Modify: `game/src/lib.rs`
- Test: inline tests; `game/client/test/rig.test.mjs` (one new test)

**Interfaces:**
- Produces:

```rust
// rig.rs
pub const BONES: usize = 18;
pub const DOFS: usize = 35;
pub const JOINT_ORDER: [(&str, usize); 17];   // (joint key, dof count), in this order:
// torso 3, neck 3, head 3, upper-left-arm 3, lower-left-arm 1, left-hand 2, left-fingers 1,
// upper-right-arm 3, lower-right-arm 1, right-hand 2, right-fingers 1,
// left-leg 3, left-foot 2, right-leg 3, right-foot 2, left-knee 1, right-knee 1
pub fn limits() -> [(f32, f32); DOFS];                    // degrees, in JOINT_ORDER then dof order
pub fn knee_y_cells(side_leg: PartIx) -> f32;             // part-local y (in cells, k + 0.5) below which a leg voxel follows the shin
pub fn matrices(pose: &Pose) -> [[f32; 16]; BONES];       // column-major; maps part-local millimetres (relative to the part's pivot) to world millimetres
pub fn bone_of(part: PartIx, local_y: i16) -> usize;      // part index, or 16 / 17 for leg voxels below the knee

// pose.rs
pub struct Pose { pub pos_mm: [i32; 3], pub yaw_mrad: i32, pub lift_mm: i32, pub angles_cdeg: [i32; DOFS] }
impl Pose { pub fn rest(pos_mm: [i32; 3], yaw_mrad: i32) -> Pose; pub fn clamped(self) -> Pose; }
pub fn parse_pose(ints: &[i64]) -> Result<Pose, String>;  // exactly 5 + DOFS integers; rejects |pos| > 100_000 mm
pub struct Placed { pub key: VoxelKey, pub row: VoxelRow, pub world_mm: [f32; 3] }
pub fn place(r: &ArenaRead<'_>, body: BodyId, pose: &Pose) -> fold3::Result<Vec<Placed>>;   // every voxel's centre, in VoxelKey order
```

Conventions to copy exactly from the client: root = rotation about +y by `yaw + π` and translation `(pos.x, pos.y + lift, pos.z)`; bone = parent × T(pivot) × joint rotations in dof order, each `sign × angle` about its axis with the side sign for `S` dofs; shin = leg × T(knee) × R(knee) × T(−knee); the foot hangs from the shin; knee = 0.52 × the foot's pivot, y snapped with `(cells − 0.5 + 0.5).floor() + 0.5` as the digest's port note describes (JavaScript `Math.round` rounds halves up). A voxel at part-local cell `(x, y, z)` is at part-local millimetres `VOXEL_MM × (x, y, z)`.

- [ ] **Step 1: Write failing tests.**
  - `rest_pose_places_voxels_where_they_were_generated`: with `Pose::rest([0,0,0], 0)` rotated back by the root's `yaw + π`, every placed voxel's centre equals `body_pivot(part) + VOXEL_MM × local` within 0.01 mm (compare in the body frame).
  - `yaw_faces_minus_z_at_zero`: at yaw 0 the body's front (+z in the body frame) maps to world −z; at yaw π/2 (1571 mrad) it maps to world −x.
  - `elbow_bends_forward_only`: left elbow at 9000 cdeg moves the left hand's origin toward the body's front and up, keeping its distance from the elbow; a negative elbow angle is clamped to 0 by `clamped()`.
  - `knee_bends_backward`: left knee at 9000 cdeg moves the left foot's origin toward the body's back and up; the thigh's voxels above the knee do not move; `bone_of(LEFT_LEG, y)` is 16 below the knee and 12 above.
  - `clamped_respects_every_limit`: an all-`i32::MAX` and an all-`i32::MIN` pose clamp to the table's limits.
  - `parse_pose_rejects_bad_input`: 39 integers, 41 integers and a position of 200,000 mm are errors. (Review Focus 1.)
  - `fixture_is_current`: generates the fixture described below and asserts it equals the checked-in file byte for byte (so a change to the rig maths forces regenerating it).
- [ ] **Step 2: Write the shared fixture.** `game/tests/fixtures/poses.json`: `{"voxel_mm":20,"anatomy":<anatomy_json()>,"cases":[{"pose":[40 ints],"matrices":[18 × 16 floats rounded to 3 decimals, millimetres]}]}` with six cases: rest; yaw 700 mrad at position (1000, 0, −2000); every dof at its upper limit; every dof at its lower limit; a mixed pose with lift −40; both knees and elbows at 9000. The Rust test writes it when the environment variable `UPDATE_FIXTURES=1` is set and otherwise compares.
- [ ] **Step 3: Add the client side of the contract.** In `game/client/test/rig.test.mjs`, a test `matches_the_server_rig` that loads the fixture, builds the rig from its anatomy and voxel size, converts each case's pose to the client's angle set (in `JOINT_ORDER`, centidegrees → degrees, mrad → rad, mm → m), calls `Rig.matrices`, and asserts every matrix element matches the fixture within 0.02 mm (rotation elements within 1e-4).
- [ ] **Step 4: Run** `cargo test -p duel` and `node --test game/client/test/` — expected: fail.
- [ ] **Step 5: Implement** `rig.rs`, `pose.rs`; generate the fixture with `UPDATE_FIXTURES=1 cargo test -p duel fixture_is_current`.
- [ ] **Step 6: Run both suites** — expected: pass, including the client contract test.
- [ ] **Step 7: Commit** (`feat(game): server rig and pose, pinned to the client by a shared fixture`)

---

### Task 3: Nerve signal

**Files:**
- Create: `game/src/strike.rs` (signal part only in this task)
- Test: inline tests

**Interfaces:**
- Consumes: `voxels` rows, `anatomy::body_pivot`, `voxels::cell_of`.
- Produces:

```rust
pub fn body_cells(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<Vec<(VoxelKey, VoxelRow, [i32; 3])>>;  // rest-pose body grid cell of each voxel
pub fn signal_of(cells: &[(VoxelKey, VoxelRow, [i32; 3])]) -> [bool; 16];
pub fn write_signal(tx: &mut ArenaWrite<'_>, body: BodyId, signal: [bool; 16]) -> fold3::Result<()>;
```

Rule: flood from every intact Brain voxel through face-adjacent (in rest-pose body cells) intact Nerve and Brain voxels, across part boundaries. A part with nerve voxels has signal when at least one of its Nerve voxels was reached. A part with no nerve voxels (fingers, feet) takes its rig parent's signal. Crushed nerve does not conduct. `bodies::spawn` and `ensure_spawned` write signal rows (all true for a fresh body).

- [ ] **Step 1: Write failing tests.**
  - `fresh_body_has_signal_everywhere`: all sixteen true.
  - `cutting_the_arm_nerve_kills_signal_below`: remove every Nerve voxel of `lower-left-arm` in one row; `lower-left-arm` is false only if no nerve voxel above the cut remains in that part (assert the exact expectation from the rule), `left-hand` and `left-fingers` are false, `upper-left-arm` and everything on the right are true.
  - `cutting_the_cord_in_the_neck_kills_everything_below`: remove the neck's Nerve voxels in one row: torso, hips, all arm and leg parts are false; head is true.
  - `crushed_nerve_does_not_conduct`: set one full row of the left leg's nerve to `Crushed`: `left-foot` is false (it inherits the leg's signal only if a leg nerve voxel is still reached; assert per the rule) and `right-leg` is true.
  - `destroying_the_brain_kills_all_signal`: remove every Brain voxel: all false.
  - `spawn_writes_signal_rows`: after `spawn`, `signal` has 16 true rows for that body.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Commit** (`feat(game): nerve signal from the brain through the voxels`)

---

### Task 4: Carving: which voxels a blade meets, and what its momentum does to them

A pure function, no database.

**Files:**
- Modify: `game/src/strike.rs`
- Test: inline tests

**Interfaces:**
- Consumes: `pose::Placed`, `schema::{Material, Weapon, Attack, Contact}`.
- Produces:

```rust
pub struct Sample { pub base: [f32; 3], pub tip: [f32; 3] }      // world mm: the blade's two ends at one instant
pub struct Knobs { pub cut_cost: i64, pub crush_cost: i64, pub speed_gain: i64, pub floor: i64 }   // thousandths, as stored
pub enum Effect { Removed, Crushed }
pub struct Outcome { pub effects: Vec<(VoxelKey, Effect)>, pub momentum: i32, pub stopped_pm: i32, pub met: u32 }
pub fn resolve(placed: &[Placed], path: &[Sample], weapon: &Weapon, attack: &Attack,
               materials: &dyn Fn(Tissue) -> Material, speed_mm_s: i32, roll_pm: i32, knobs: &Knobs) -> Outcome;
pub const MAX_SAMPLES: usize = 64;
pub const SUBSTEPS: usize = 4;
```

Rules:
- The blade at any instant is the segment base→tip. Between consecutive samples it moves linearly; each interval is checked at `SUBSTEPS` evenly spaced instants.
- A voxel is **met** at the first instant its centre is within `weapon.half_thickness_mm + VOXEL_MM / 2` of the segment. Voxels are processed in order of that instant, ties by distance to the segment, then by `VoxelKey`.
- Starting momentum = `attack.base_momentum × roll_pm / 1000 + speed_mm_s × knobs.speed_gain / 1_000_000` (with defaults, 1 m/s adds 5). `roll_pm` is 850..=1150, supplied by the caller.
- `spread = 1 + weapon.contact_area / 100` (as a ratio; use per-mille integer maths or f32, but be deterministic).
- For each met voxel while momentum ≥ `knobs.floor / 1000`:
  - **Edged or piercing, blade not yet stopped:** if momentum ≥ `shear_y × spread`: the voxel is `Removed` and momentum drops by `shear_f × cut_cost / 1000` (halved if the voxel was already crushed). Otherwise the blade is now stopped at this instant, and this voxel is handled by the blunt rule.
  - **Blunt, or the blade is stopped:** if momentum ≥ `impact_y × spread`: an intact voxel becomes `Crushed` and momentum drops by `impact_f × crush_cost / 1000`, then is multiplied by `(1000 − absorb_pm) / 1000`. Otherwise momentum is multiplied by `0.15 × (1000 − absorb_pm) / 1000`.
  - A stopped blade keeps meeting voxels only until momentum falls below the floor; it does not remove anything further.
- `stopped_pm` is −1 if the blade was never stopped, else the stopping instant as a fraction of the whole path, per mille. `momentum` is the starting momentum. `met` counts met voxels.

- [ ] **Step 1: Write failing tests** on hand-built `Placed` sets (a helper that builds a limb: a cylinder along y, 5 voxels across, skin ring, muscle, a bone core of 2–3 voxels, one nerve voxel beside it, 20 rows tall):
  - `a_miss_changes_nothing`: a path a metre away gives no effects, `met == 0`, `stopped_pm == −1`. (Review Focus 2.)
  - `voxels_are_met_in_path_order`: a blade sweeping in +x meets the −x skin first; the order of `effects` follows x.
  - `a_slab_is_one_voxel_thick`: a horizontal sweep through the limb's middle removes voxels from exactly one row (two if the plane sits on a row boundary; put it at a row centre and assert one).
  - `enough_momentum_severs_the_limb`: with the broadsword heavy attack, roll 1000, speed 0 and default knobs, the slab row has no voxels left.
  - `a_light_cut_stops_at_bone`: with the light attack, roll 1000, speed 0: skin and muscle on the entry side are removed, at least one Bone voxel of the slab remains, `stopped_pm` is not −1, and at least one voxel is `Crushed`.
  - `speed_adds_momentum`: the light attack at 8,000 mm/s removes more voxels than at 0.
  - `crushed_voxels_cut_cheaper`: pre-crushing the slab lets the light attack remove more.
  - `armor_stops_a_light_cut`: wrapping the limb in one layer of Armor voxels: the light attack removes no tissue voxel.
  - `deterministic`: two calls with the same inputs give identical outcomes.
  - `path_limits`: a path of one sample gives no effects; `resolve` never indexes past `MAX_SAMPLES` (the caller enforces the cap; assert in the function with a debug assert and test the caller in Task 6).
- [ ] **Step 2: Calibration test on the real body** `heavy_sword_takes_a_forearm_and_not_a_torso` (uses `pose::place` on a spawned memory database at rest): a horizontal heavy sweep through the middle of `lower-left-arm` at speed 0 leaves no voxel of that part in the slab row; the same sweep through the torso at chest height is stopped (`stopped_pm != −1`) and removes fewer than half of the torso voxels in its row; a light sweep through the forearm leaves Bone in the row. If the default knobs cannot satisfy all three, change `strike.cut_cost` / `strike.crush_cost` defaults (Task 1's table) until they do, and report the values chosen and the momentum left after each cut.
- [ ] **Step 3: Run** — expected: fail.
- [ ] **Step 4: Implement** `resolve`.
- [ ] **Step 5: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 6: Commit** (`feat(game): carve voxels along a blade path by momentum and material`)

---

### Task 5: Capabilities as fold3 views

**Files:**
- Modify: `game/src/schema.rs`
- Create: `game/src/caps.rs`
- Test: inline tests

**Interfaces:**
- Consumes: `intact`, `baseline`, `signal`.
- Produces:

```rust
// schema.rs, views
#[view] pub part_works: MapView<(BodyId, PartIx), bool>,   // enough bone left AND signal
#[view] pub caps:       MapView<(BodyId, u8), bool>,       // capability index -> holds

// caps.rs
pub const GRASP_LEFT: u8 = 0;  pub const GRASP_RIGHT: u8 = 1;
pub const STAND_LEFT: u8 = 2;  pub const STAND_RIGHT: u8 = 3;
pub const CONSCIOUS: u8 = 4;   pub const ALIVE: u8 = 5;
pub const CAPS: usize = 6;
pub fn read(r: &ArenaRead<'_>, body: BodyId) -> fold3::Result<(u16 /* part_works bits */, u8 /* caps bits */)>;
```

Rules:
- `part_works(body, part)` = `signal(body, part)` and `intact(body, part, Bone) × 1000 ≥ baseline(body, part, Bone) × 500`. A part with no bone at spawn needs only signal. (The 50% threshold is a constant in the view: fold3 views cannot read the tuning table. Say so in a comment.)
- Grasp left = `left-hand`, `lower-left-arm` and `upper-left-arm` all work; right likewise.
- Stand left = `left-leg` and `left-foot` work; right likewise.
- Alive = at least one intact Brain voxel and one intact Heart voxel. Conscious = alive and at least half the Brain voxels intact.
- These must be fold3 views, maintained by fold3 inside the strike's commit, not values computed per request. Read `.reference/fold3/tests/shop.rs` and `src/stream/mod.rs` for joins (`with`, `join`, `matching`, `without`), `map`, `count`, `min`/`max` and `reduce`. If a rule cannot be expressed with fold3's operators, stop and report which one and why rather than computing it outside fold3.

- [ ] **Step 1: Write failing tests.**
  - `fresh_body_can_do_everything`: `read` gives all 16 part bits and all 6 capability bits.
  - `half_the_forearm_bone_gone_stops_the_grasp`: remove 60% of `lower-left-arm` Bone voxels: `part_works` false for that part, `GRASP_LEFT` false, `GRASP_RIGHT` true.
  - `no_signal_no_function`: set `signal(body, left-leg)` false: `STAND_LEFT` false with all bone intact.
  - `crushed_bone_counts_as_gone`: set 60% of a part's bone `Crushed`: it stops working.
  - `no_heart_no_life`: remove all Heart voxels: `ALIVE` and `CONSCIOUS` false.
  - `half_a_brain_is_not_conscious`: remove 60% of Brain voxels: `ALIVE` true, `CONSCIOUS` false.
  - `views_update_in_the_same_commit`: inside one `db.write`, remove bone voxels and read `caps` before returning: it already reflects the removal. (This is how the strike transaction will read consequences.)
  - `bodies_do_not_leak`: damaging body 2 leaves body 1's bits unchanged.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.** Bump `FORMAT_VERSION` only if a stored type changed (views alone need a `SCHEMA_VERSION` bump instead: check the comment in `schema.rs`).
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Commit** (`feat(game): capabilities as fold3 views over voxels and signal`)

---

### Task 6: The strike transaction, reset, and the wire

**Files:**
- Modify: `game/src/strike.rs`, `game/src/bodies.rs`, `game/src/wire.rs`, `game/src/session.rs`
- Test: inline tests; `game/tests/server.rs`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:

```rust
// strike.rs
pub struct Request { pub attacker: BodyId, pub target: BodyId, pub weapon: String, pub attack: String, pub variant: String,
                     pub speed_mm_s: i32, pub pose: Pose, pub path: Vec<Sample> }
pub struct Struck { pub id: u64, pub removed: u32, pub crushed: u32, pub stopped_pm: i32, pub momentum: i32, pub absorbed: i32 }
pub fn apply(db: &Db<Arena>, req: &Request, now_ms: u64, roll_pm: i32) -> Result<Struck, String>;
// bodies.rs
pub fn reset(db: &Db<Arena>) -> fold3::Result<()>;     // respawns PLAYER and CLONE in one transaction, signal all true
```

`apply`, in one `db.write`:
1. Refuse (Err, nothing written) when: attacker or target is not a body; attacker == target; the weapon or attack row is missing; the path has fewer than 2 or more than `MAX_SAMPLES` samples; any sample coordinate is not finite or is further than 100 m from the origin; the attacker's previous strike (latest `strikes` row with that attacker) was less than that strike's `windup + active + recover` milliseconds before `now_ms`.
2. Clamp the pose, `place` the target, `resolve` with material rows and knobs read in the same transaction.
3. Remove `Removed` voxels and upsert `Crushed` ones; recompute and write the target's signal; push the `Strike` row. `absorbed` = starting momentum minus what was left.
4. Return the summary. A strike that meets nothing still records a `Strike` row with zero counts and writes no voxel.

Wire (extend `wire.rs`; formats are whitespace-separated integers and identifiers on one text line):

| Direction | Frame |
|---|---|
| client → server | `strike <attacker> <target> <weapon> <attack> <variant> <speed_mm_s> <40 pose ints> <n> <6n sample ints: base x y z, tip x y z, in mm>` |
| client → server | `reset` |
| server → sender | text `struck\n<id> <removed> <crushed> <stopped_pm> <momentum> <absorbed>` |
| server → all, on connect and on change | text `caps\n<body> <part_works bits as decimal> <caps bits as decimal>` one line per body |
| server → each client on connect, after `tuning` | text `arms\n<arms_json>` |

`session.rs`: `strike` calls `apply` with the wall clock and a roll from a small deterministic generator seeded per session (no crates: an xorshift on the clock is fine), replies `struck` to the sender or `error`; `reset` calls `bodies::reset`. A third forwarder thread watches the `caps` view (subscribe in the same setup read as the others) and sends a `caps` frame to its client on every commit that changes it. Voxel changes reach clients through the existing changes frames; no new voxel frame.

- [ ] **Step 1: Write failing tests** (strike.rs, with a memory database, bodies spawned, arms seeded):
  - `a_heavy_sweep_through_the_forearm_severs_the_grasp`: `apply` with a rest pose and a horizontal path through the clone's left forearm: `removed > 0`, the forearm's slab row is empty in `voxels`, a `strikes` row exists with those counts, `signal` is false for `left-hand`, and `caps` has `GRASP_LEFT` false, all read after the call.
  - `one_transaction`: subscribe to `voxels` before the call; exactly one commit arrives containing all removals.
  - `a_miss_records_a_strike_and_changes_no_voxel`: counts are zero, one `strikes` row, no voxel commit. (Review Focus 2.)
  - `refusals_change_nothing`: each refusal in the list above returns `Err` and leaves `voxels`, `strikes` and `signal` unchanged; include 65 samples, a NaN-producing sample (parse layer: non-integer text), a coordinate of 200,000,000 mm, an unknown weapon, attacker == target. (Review Focus 1.)
  - `cadence_is_enforced`: a second heavy strike 300 ms after the first is refused; one at 1,200 ms is accepted.
  - `pose_is_clamped`: a pose with every angle at `i32::MAX` is accepted and behaves as the limit pose.
  - `second_strike_sees_the_first`: two identical strikes (spaced past the cadence): the second removes no voxel the first removed, and `intact` counts never go negative. (Review Focus 3.)
  - `strike_after_reset_hits_a_whole_body`: strike, `reset`, strike again with the same path: the second strike's `removed` equals the first's. (Review Focus 3.)
  - `reset_restores_everything`: after damage and `reset`, voxel counts equal baseline, signal all true, caps all true.
- [ ] **Step 2: Write failing wire and server tests** (`wire.rs` unit tests and `tests/server.rs`):
  - `parses_a_strike_line` and `rejects_malformed_strike_lines` (too few ints, non-integer, n not matching the sample count, n = 0, n = 65).
  - `connect_sends_arms_and_caps`: a new connection receives `scale`, `anatomy`, `tuning`, `arms`, two snapshots and a `caps` frame with both bodies fully capable; update the existing connect-order tests.
  - `strike_round_trip`: a client sends a valid `strike` line; it receives `struck` with `removed > 0`; both connected clients receive a changes frame for body 2 and a `caps` frame; the other client does not receive `struck`.
  - `bad_strike_gets_an_error_frame`: garbage after `strike` produces an `error` frame to the sender and nothing to the other client. (Review Focus 1.)
  - `reset_resends_whole_bodies`: after `reset` both clients receive changes frames restoring the removed voxels and a `caps` frame with everything capable.
- [ ] **Step 3: Run** — expected: fail.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `cargo test --workspace` — expected: pass.
- [ ] **Step 6: Commit** (`feat(game): strike transaction, reset, and their wire messages`)

---

### Task 7: Client: attack variants, timeline, arm poses and the blade

**Files:**
- Create: `game/client/attack.js`, `game/client/test/attack.test.mjs`
- Modify: `game/src/page.rs` (add `attack.js` after `motion.js`), `game/client/net.js` (decode `arms`)

**Interfaces:**
- Consumes: `Rig` (angle sets, `matrices`, `clamp`), `Motion.angles`, `Mat`, the `arms` message.
- Produces `window.Attack`:
  - `variant(move) -> "sweep-left" | "sweep-right" | "thrust" | "chop" | "lunge"` from `{ fwd, side, ground, boost }` (the movement input and state at the click): in the air → `chop`; during or within 150 ms after a boost → `lunge`; `fwd > 0.5` and `|side| < 0.5` → `thrust`; otherwise a sweep, coming from the side being moved toward (`side < 0` → `sweep-left`), and `sweep-right` when standing still.
  - `start(def, kind, variant, t) -> swing` where `def` is the attack row from `arms`, `kind` is `"light" | "heavy"`; `phase(swing, t) -> { stage: "windup" | "active" | "recover" | "done", u }` with `u` in 0..1 within the stage; `swing.stoppedAt` (0..1 of the active stage, or null) freezes the active stage at that point for the hit-pause.
  - `apply(rig, angles, swing, t) -> angles`: overwrites the right arm's joints (`upper-right-arm`, `lower-right-arm`, `right-hand`) and adds waist twist for the swing's stage, on top of the angles `Motion.angles` produced, then the caller clamps.
  - `blade(rig, bones, weapon) -> { base: [x,y,z], tip: [x,y,z] }` in world metres: the blade starts `grip_mm` along the hand's grip axis from the right-hand bone's origin and runs `blade_mm` further. The grip axis is a fixed direction in the hand bone's frame, chosen so that in the rest pose the blade points forward and slightly up.
  - `path(rig, root, baseAngles, weapon, swing, fromU, n) -> [{ base, tip }]`: the blade at `n` evenly spaced points of the active stage from `fromU` to 1, posing the rig for each (pure; used for prediction and the reticle).

Swing shapes (active stage; windup moves to the start pose, recover returns to the carried pose):

| Variant | Blade motion |
|---|---|
| sweep-left / sweep-right | a roughly horizontal arc at chest height across the front, from that side to the other, at least 100° of travel |
| thrust | the tip travels forward along the facing direction by at least 0.8 m at chest height |
| chop | the tip descends from above head height to below waist height in the body's forward plane |
| lunge | as thrust, with a further 15° forward lean at the waist |

- [ ] **Step 1: Write failing tests** (fixture rig from `game/tests/fixtures/poses.json`'s anatomy):
  - `variant_follows_movement`: one assertion per rule above.
  - `phases_follow_the_attack_row`: with windup 180, active 160, recover 260: `phase` at 100 ms is windup, at 250 ms active, at 400 ms recover, at 700 ms done.
  - `a_stopped_swing_freezes`: with `stoppedAt = 0.4`, the active stage's `u` never exceeds 0.4 and the swing still ends.
  - `apply_only_touches_the_right_arm_and_waist`: every other joint's angles are unchanged.
  - `apply_stays_within_limits_after_clamp` for every variant across the whole timeline.
  - `sweep_is_horizontal_and_wide`: over the active stage the tip's height stays within 0.25 m of its mean, and the tip's bearing around the body changes by at least 100°; `sweep-left` and `sweep-right` travel in opposite directions.
  - `thrust_goes_forward`: the tip's forward distance from the hips grows by at least 0.8 m.
  - `chop_comes_down`: the tip starts above 1.7 m and ends below 0.9 m.
  - `blade_has_the_weapon_length`: `|tip − base|` is 0.9 m and `|base − hand origin|` is 0.12 m for the broadsword.
  - `path_is_continuous`: adjacent samples of a 12-point path are less than 0.5 m apart at the tip.
  - `decodes_arms` in `net.test.mjs`.
- [ ] **Step 2: Run** `node --test game/client/test/` — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected: pass; `cargo build -p duel` succeeds.
- [ ] **Step 5: Commit** (`feat(client): attack variants, timeline, arm poses and blade`)

---

### Task 8: Client: input, the sword in the hand, and the swing on screen

**Files:**
- Modify: `game/client/input.js`, `game/client/render.js`, `game/client/main.js`, tests

**Interfaces:**
- Consumes: `Attack`, `Render`, `Voxels`.
- Produces:
  - `Input`: left mouse button → `attack: "light"`, right → `attack: "heavy"` (one-shot, cleared by `Input.takeAttack(i)`), only while the pointer is locked and the panel is closed; the context menu is suppressed on the canvas. `KeyR` → one-shot `reset` (`Input.takeReset(i)`).
  - `Render.setBody` accepts a body whose voxels all use bone 0; `main.js` draws the sword as its own voxel set (id 100, one part) built on the client from the weapon row: a blade `blade_mm` long, 2 voxels wide and 1 thick, a crossguard 6 voxels wide, and a grip, in a light steel colour with a darker grip. Its bone 0 matrix places it along the blade from `Attack.blade`.
  - `main.js`: a click starts a swing if none is running and the right hand can grasp (from `caps`, default true until known); the player's angles each frame are `Motion.angles` → `Attack.apply` → `Rig.clamp` → `Rig.matrices`. In first person the player's own arm and sword are visible.

- [ ] **Step 1: Write failing tests.**
  - `mouse_buttons_make_attacks`: button 0 sets `light`, button 2 sets `heavy`; `takeAttack` returns it once; nothing is set while unlocked or with the panel open.
  - `r_requests_a_reset_once`.
  - `sword_model_matches_the_weapon_row`: the generated voxel set is `blade_mm / voxelMm` cells long along the blade axis and all its voxels use part 0.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test game/client/test/`, `node --check` on changed files, `cargo build -p duel`.
- [ ] **Step 5: Commit** (`feat(client): mouse attacks, the sword in hand, swings on screen`)

---

### Task 9: Client: contact, the strike message, and revealing the cut

**Files:**
- Create: `game/client/cut.js`, `game/client/test/cut.test.mjs`
- Modify: `game/client/net.js` (`struck`, `caps`), `game/client/main.js`, `game/src/page.rs`

**Interfaces:**
- Consumes: `Attack.blade`, `Attack.path`, the target's rig bones and voxel set, `net.send`.
- Produces `window.Cut`:
  - `touches(blade, targetPoints, reach) -> boolean`: whether the blade segment is within `reach` of any of the target's voxel centres (`targetPoints` is a flat array of world positions of the target's drawn voxels for this frame; `reach` = half thickness + half a voxel, in metres).
  - `request(ids, weaponId, kind, variant, speed, targetPose, samples) -> string`: the `strike` text line in the server's format (metres → mm, radians → mrad, degrees → centidegrees, joint order as in `game/tests/fixtures/poses.json`'s contract), with at most 64 samples.
  - `pending()` → a reveal queue: `hold(q, changes)` takes the target's incoming removals and crushes while a swing is active; `release(q, blade, pointOf, reach) -> changes` returns the held changes whose voxel the blade has now reached; `flush(q) -> changes` returns everything left; `drop(q)` discards.

Behaviour in `main.js`:
1. While a swing is in its active stage and no strike has been sent for it, test `Cut.touches` each frame against the clone. On the first touch, build the remaining path with `Attack.path` (12 samples from the current `u`), read the clone's current angle set and root, and send `Cut.request`.
2. While a swing is active, changes frames for the target body are held rather than applied. Each frame, `release` applies the ones the blade has reached. When the swing's active stage ends, or 400 ms after the strike was sent, whichever is later, `flush` applies the rest.
3. On `struck`: if `stopped_pm ≥ 0`, set `swing.stoppedAt` to the matching point of the active stage and pause the swing for `strike.hit_pause_ms`. Give the clone a flinch proportional to `absorbed` (a brief waist bend away from the blow, capped at 15°, decaying over 300 ms).
4. A swing that never touches sends nothing.
5. On `reset` (the R key sends `reset`; the server's whole-body changes arrive): `drop` the queue, cancel any swing, clear the flinch.
6. Changes frames for a body with no active swing against it are applied immediately, as today.

- [ ] **Step 1: Write failing tests.**
  - `touches_only_within_reach`: a blade 5 cm from a point with reach 2 cm is false; at 1 cm true; an empty target is false. (Review Focus 2.)
  - `request_has_the_server_format`: for a known pose and two samples, the line splits into `strike`, six header fields, 40 pose integers, `2`, and 12 sample integers with the expected values (assert a few exactly, including a negative coordinate and the centidegree conversion).
  - `request_caps_samples_at_64`.
  - `held_changes_are_released_as_the_blade_reaches_them`: three removals at increasing distance along a sweep are released one by one as the blade advances; none is released early.
  - `flush_returns_everything_left`: including a removal the blade never comes near. (Review Focus 4.)
  - `drop_discards`: after `drop`, `release` and `flush` return nothing. (Review Focus 5.)
  - `decodes_struck_and_caps` in `net.test.mjs`: `struck\n7 120 14 430 172 160` → `{type:"struck", id:7, removed:120, crushed:14, stoppedPm:430, momentum:172, absorbed:160}`; `caps\n2 65535 63` → `{type:"caps", bodies: Map(2 → {parts: 65535, caps: 63})}`.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node --test game/client/test/`, `node --check`, `cargo test --workspace`.
- [ ] **Step 5: Commit** (`feat(client): contact, strike request, and cut reveal in step with the swing`)

---

### Task 10: Client: reticle, consequences on the clone, and the condition list

**Files:**
- Create: `game/client/hud.js`, `game/client/test/hud.test.mjs`
- Modify: `game/client/main.js`, `game/client/motion.js`, `game/src/page.rs`

**Interfaces:**
- Consumes: `Attack.variant`, `Attack.path`, the camera matrices, `caps` messages.
- Produces `window.Hud`:
  - `reticle(samples, viewProj, width, height) -> [{x, y}]`: the predicted blade-tip path of the attack the player would make right now (light, with the variant for the current movement), projected to screen pixels; points behind the camera are dropped. `main.js` recomputes it every frame from the player's current state and draws it on a 2D canvas laid over the game canvas: a thin line for a sweep or chop, a small ring for a thrust or lunge (when the projected path is shorter than 24 px), plus a centre dot. Both camera modes.
  - `conditions(parts, caps, names) -> string[]`: human-readable lines for a body from its bits, e.g. `left arm useless`, `cannot grasp (left)`, `cannot stand (right)`, `unconscious`, `dead`; empty when everything works. Shown as a small text list near the top left for the clone.
- `Motion.angles` gains optional state fields `limp` (a 16-bit mask of parts that do not work) and `down` (true when the body cannot stand on either leg, is unconscious or is dead): a limp arm part hangs with its joints at rest and no swing; with `down`, the body sinks to its knees over 400 ms (hips and knees flexed, waist bent forward) and stays there. The clone's state gets these from `caps`.

- [ ] **Step 1: Write failing tests.**
  - `reticle_projects_the_tip_path`: with a camera looking down −z and samples spread along x at z = −2, the points are ordered left to right across the screen centre row.
  - `reticle_drops_points_behind_the_camera`.
  - `conditions_name_what_is_lost`: all bits set → `[]`; left-hand part bit clear and `GRASP_LEFT` clear → includes `cannot grasp (left)`; `ALIVE` clear → `["dead"]` only.
  - `limp_parts_do_not_swing`: at speed 8 with `limp` covering the left arm parts, the left arm's joint angles equal the rest values while the right arm still swings.
  - `down_lowers_the_body`: with `down` true, after 400 ms the hips' height is at least 0.35 m lower than standing and no joint exceeds its limits.
  - `down_is_continuous`: sampling the 400 ms transition in 20 steps, no angle jumps by more than 12° between steps.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both suites and `cargo build -p duel`.
- [ ] **Step 5: Commit** (`feat(client): reticle, limp and downed poses, condition list`)

---

### Task 11: Play-through, documentation and hand-off

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`

- [ ] **Step 1: Verify in a browser** (the controller does this; implementers without a browser skip to Step 2 and say so). With a fresh store, in a browser that allows pointer lock:
  - The sword is in the right hand in both camera modes; the reticle changes shape between standing (line), moving forward (ring) and jumping (vertical line).
  - A heavy sweep through the clone's forearm removes a visible slice; muscle and bone colours show on the cut faces; the arm below the cut hangs limp; the condition list shows the lost grasp.
  - A light cut to the torso stops: the blade halts in the body with a brief pause, and the clone flinches.
  - A swing in empty air completes and changes nothing.
  - R restores both bodies at once, including mid-swing.
  - Cutting through the neck's cord drops the clone to its knees and lists it as unable to stand.
  - `/body/2.json` after damage is still a valid paper-doll/v3 document with reduced integrity (`node crates/paperdoll/tests/schema.mjs`).
  - The browser console has no errors.
- [ ] **Step 2: Update `README.md`**: controls (left and right mouse, R), what a strike does, the new tuning keys, and that the store format changed.
- [ ] **Step 3: Update the design's section 14** with what this stage decided: the pose message, the rigid-server tolerance, the reveal queue, the capability thresholds being constants in views, and what moved to stage 2B.
- [ ] **Step 4: Run** `cargo test --workspace` and `node --test game/client/test/` — expected: pass.
- [ ] **Step 5: Commit** (`docs: stage 2A`)
- [ ] **Step 6: Stop.** The owner plays stage 2A before stage 2B (severing, loose pieces, the other five weapons, weapon choice) is planned.
