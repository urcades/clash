# Stage 1: Arena and Body Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local server and browser page where the player runs, jumps and dashes around an empty arena in first or third person, next to an idle clone, with both bodies made of tissue-typed voxels stored in fold3 and movement constants editable live.

**Architecture:** One Rust process owns a fold3 database (bodies, paperdoll structure, voxels, tuning) and serves a page plus one WebSocket. The browser owns motion, the rig, the camera and rendering; it receives voxels and tuning from fold3 subscriptions. Structural body changes go through a Rust port of the paperdoll kernel.

**Tech Stack:** Rust 2024 (cargo 1.99), fold3 at commit `81cc070` as a path dependency, no other crates. Browser: plain JavaScript, WebGL2, no libraries, no build step. Node 26 for JavaScript tests (`node --test`).

**Spec:** `docs/superpowers/specs/2026-11-12-voxel-duel-arena-design.md`. This plan covers build-order stage 1 only. Stages 2 to 4 get their own plans after this one is reviewed with the owner.

## Global Constraints

- No third-party crates beyond what fold3 itself needs. No JavaScript libraries or build step.
- fold3 is a path dependency on `../fold3` (from the workspace root: `/Users/edouard/Developer/fold3`), which must be at commit `81cc070` or later.
- fold3 stores no floats: every stored number is an integer. Lengths are millimetres, tuning values are thousandths.
- Voxel size is 25 mm. One arena unit ("block") is one metre.
- The body is the 16-part combatant: `head`, `neck`, `torso`, `hips`, `upper-left-arm`, `lower-left-arm`, `left-hand`, `left-fingers`, `upper-right-arm`, `lower-right-arm`, `right-hand`, `right-fingers`, `left-leg`, `left-foot`, `right-leg`, `right-foot`.
- Voxels are the truth. No table stores integrity or any hit-point total.
- Positions, velocities, poses and camera never go into fold3.
- Nothing from blocks beyond `kit`'s `http`, `ws`, `deflate` and serve loop, and `movement.js`. (The design also lists `controls.js`; on reading, it is weapon-sight and scroll-wheel code, so it is not lifted.)
- Movement defaults: run 8 blocks/s, gravity 27.5 blocks/s², jump height 1.2 blocks, fixed step 15 ms. Wall-running, wall-jumping and sliding are off.
- Open the database on disk with fold3's default (relaxed) durability, at `data/arena`.
- Commit after every task. End commit messages with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. **Server restarted with an existing `data/` directory:** bodies are not spawned a second time, and tuning values set earlier are still in effect. (Test in Task 6.)
2. **Tuning panel given bad input** (empty, not a number, absurd magnitude, negative gravity): the server refuses it, the stored value is unchanged, and the game keeps running. (Tests in Task 5.)
3. **Pointer lock lost or window blurred while keys are held:** all held keys are released, so the player does not keep running. (Test in Task 11.)
4. **Page reloaded or a second tab opened while the server runs:** each connection gets a complete snapshot and sees no duplicated bodies. (Test in Task 7.)
5. **Stored data written by an older version of a row type:** the server exits with a message naming `data/arena` and telling the owner to delete it, not a panic or garbled bodies. (Test in Task 6.)

---

## File Structure

```
Cargo.toml                       workspace: crates/paperdoll, crates/kit, game
.gitignore                       target/, data/, .reference/
crates/paperdoll/src/lib.rs      re-exports
crates/paperdoll/src/body.rs     document types, Side, id grammar
crates/paperdoll/src/validate.rs the eight laws, derive_layout
crates/paperdoll/src/ops.rs      the seven editing operations
crates/paperdoll/src/json.rs     Json value, writer, document_to_json
crates/kit/src/{lib,http,ws,deflate}.rs   lifted server pieces
game/Cargo.toml                  package `duel`
game/src/main.rs                 startup, routes, socket hand-off
game/src/schema.rs               fold3 schema `Arena` and row types
game/src/anatomy.rs              the 16 parts: ids, rig parents, pivots, shapes, paperdoll body
game/src/voxels.rs               fills one part's shape with tissue-typed voxels
game/src/bodies.rs               spawn a body into fold3, export it as paper-doll/v3
game/src/tuning.rs               defaults, bounds, set, reset
game/src/wire.rs                 message encoding
game/src/session.rs              one WebSocket: snapshot, forwarding, client messages
game/src/page.rs                 HTML page and the concatenated, hashed game.js
game/client/movement.js          lifted movement step (global `Move`)
game/client/mat.js               4x4 matrix helpers (global `Mat`)
game/client/rig.js               bone poses from movement state (global `Rig`)
game/client/voxels.js            voxel sets, exposed-face filter (global `Voxels`)
game/client/input.js             keys, taps, pointer lock (global `Input`)
game/client/net.js               socket, message decoding (global `Net`)
game/client/render.js            WebGL2 instanced cubes, arena, camera
game/client/panel.js             tuning panel
game/client/main.js              frame loop
game/client/test/*.test.mjs      node tests; `load.mjs` loads the globals
.reference/                      read-only clones for the implementer (not committed)
```

Client scripts are plain scripts that assign one global each (`window.Move = …`), as blocks does, so the same file runs in the browser and in Node. `game/client/test/load.mjs` sets `globalThis.window = globalThis` and evaluates the named files.

---

### Task 1: Workspace, references, and fold3 check

**Files:**
- Create: `Cargo.toml`, `.gitignore`, `crates/paperdoll/Cargo.toml`, `crates/paperdoll/src/lib.rs`, `crates/kit/Cargo.toml`, `crates/kit/src/lib.rs`, `game/Cargo.toml`, `game/src/main.rs`

**Interfaces:**
- Produces: a workspace where `cargo test --workspace` runs; package names `paperdoll`, `kit`, `duel`; `.reference/` clones used by later tasks.

- [ ] **Step 1: Initialise git and fetch references**

```bash
git init
mkdir -p .reference
gh repo clone urcades/paperdoll .reference/paperdoll && git -C .reference/paperdoll checkout 6c047992c8ee364a2f3d9af789f1fdc6a0055019
gh repo clone urcades/paperdoll-viewer .reference/paperdoll-viewer && git -C .reference/paperdoll-viewer checkout 07e1b22909f0c3d3ec11780b7fc2cd987fda4570
gh repo clone flowercomputers/flowerpanel-gallery .reference/flowerpanel-gallery && git -C .reference/flowerpanel-gallery checkout 9e33554c5485129e11a49a931b77a101598ee451
```

- [ ] **Step 2: Check fold3**

Run: `git -C ../fold3 merge-base --is-ancestor 81cc070 HEAD && echo ok`
Expected: `ok`. If not, stop and ask the owner to update `../fold3`; do not pull it yourself.

- [ ] **Step 3: Create the workspace**

Root `Cargo.toml`: `[workspace]` with `resolver = "3"`, members `crates/paperdoll`, `crates/kit`, `game`. All packages `edition = "2024"`. `duel` depends on `fold3 = { path = "../../fold3" }`, `paperdoll = { path = "../crates/paperdoll" }`, `kit = { path = "../crates/kit" }`. `paperdoll` and `kit` have no dependencies. `.gitignore`: `target/`, `data/`, `.reference/`. `game/src/main.rs` is an empty `fn main() {}` for now.

- [ ] **Step 4: Verify**

Run: `cargo build --workspace`
Expected: builds, including fold3.

- [ ] **Step 5: Commit** (`chore: workspace skeleton`; include `docs/`)

---

### Task 2: paperdoll kernel port: types, validation, operations

Port of `.reference/paperdoll/src/protocol.ts`, following `.reference/paperdoll/docs/spec.md` (laws at lines 72–158, operations at 264–364). Leave out JSON parsing, `migrateV1`, `migrateV2`, address resolution and the portable-JSON profile.

**Files:**
- Create: `crates/paperdoll/src/body.rs`, `validate.rs`, `ops.rs`; modify `lib.rs`
- Test: `crates/paperdoll/tests/kernel.rs`

**Interfaces:**
- Produces:

```rust
pub const PROTOCOL: &str = "paper-doll/v3";
pub type VesselId = String;
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Side { Top, Right, Bottom, Left }
impl Side { pub fn opposite(self) -> Side; pub fn as_str(self) -> &'static str; pub const ALL: [Side; 4]; }
pub fn is_id(s: &str) -> bool;                      // ^[a-z][a-z0-9-]*$
pub struct AcceptToken { pub kind: String, pub ty: Option<String> }
pub struct Element { pub kind: String, pub ty: Option<String>, pub id: Option<String>, pub data: Option<Json>, pub body: Option<Body> }
pub struct Endpoint { pub vessel: VesselId, pub side: Side }
pub struct Connection { pub from: Endpoint, pub to: Endpoint }
pub struct Vessel { pub accepts: Option<Vec<AcceptToken>>, pub contains: Vec<Element>, pub ports: BTreeMap<Side, Endpoint> }
pub struct Body { pub root: VesselId, pub vessels: BTreeMap<VesselId, Vessel> }
pub struct ProtocolError { pub path: String, pub message: String }
pub struct Layout { pub figure: BTreeMap<VesselId, (i32, i32)>, pub free: Vec<VesselId>, pub connections: Vec<Connection> }

pub fn validate(body: &Body) -> Vec<ProtocolError>;   // all eight laws; empty means valid
pub fn derive_layout(body: &Body) -> Layout;
pub fn matches(token: &AcceptToken, element: &Element) -> bool;
pub fn is_accepted(vessel: &Vessel, element: &Element) -> bool;

pub struct InsertVessel { pub id: Option<VesselId>, pub at: Option<Endpoint> }   // derive Default
pub fn connect(body: &Body, from: &Endpoint, to: &Endpoint) -> Result<(Body, Vec<Connection>), ProtocolError>;
pub fn disconnect(body: &Body, endpoint: &Endpoint) -> Result<(Body, Option<Connection>), ProtocolError>;
pub fn insert_vessel(body: &Body, vessel: Vessel, options: InsertVessel) -> Result<(Body, VesselId, Option<Connection>), ProtocolError>;
pub fn delete_vessel(body: &Body, id: &str, collapse_opposite_neighbors: bool) -> Result<(Body, Vessel, Option<Connection>), ProtocolError>;
pub fn insert_element(body: &Body, vessel: &str, element: Element, at: Option<usize>) -> Result<Body, ProtocolError>;
pub fn remove_element(body: &Body, vessel: &str, index: usize) -> Result<(Body, Element), ProtocolError>;
pub fn move_element(body: &Body, from: &str, index: usize, to: &str) -> Result<Body, ProtocolError>;
```

All types derive `Clone, Debug, PartialEq`. `Json` comes from Task 3; declare it there and use it here, or do Tasks 2 and 3 in one sitting.

- [ ] **Step 1: Write failing tests** in `tests/kernel.rs`. Port the cases in `.reference/paperdoll/test/protocol.test.ts` that concern laws 1–8 and the seven operations (skip parsing, migration, address and portable-JSON cases). At minimum these named tests:

| Test | Asserts |
|---|---|
| `single_root_is_valid` | a body with one vessel `torso` as root validates with no errors |
| `missing_root_is_rejected` | `root` naming an absent vessel yields an error (law 1) |
| `one_sided_port_is_rejected` | a port without its reciprocal yields an error (law 2) |
| `non_opposite_sides_are_rejected` | `top` wired to `left` yields an error (law 3) |
| `overlapping_layout_is_rejected` | two vessels landing on one grid cell yield an error (law 4) |
| `ported_but_unreachable_is_rejected` | two connected vessels outside the root's component yield an error; a port-less extra vessel does not (law 5) |
| `unaccepted_element_is_rejected` | element `{kind:"item",ty:"helm"}` in a vessel accepting only `{kind:"tissue"}` yields an error (law 6) |
| `duplicate_element_id_is_rejected` | two elements with id `skin` in one vessel yield an error (law 8) |
| `connect_displaces_occupied_endpoints` | connecting onto an occupied endpoint returns the old connection in the displaced list and leaves reciprocal ports |
| `connect_requires_opposite_sides` | `connect(top → top)` is `Err` |
| `disconnect_empty_endpoint_is_noop` | returns the same body and `None` |
| `insert_vessel_picks_vessel_n` | with no id, into a body containing `vessel-1`, the chosen id is `vessel-2` |
| `insert_vessel_at_occupied_endpoint_splits` | the old neighbour ends up connected to the new vessel and the old connection is returned |
| `delete_vessel_refuses_root` | `Err` |
| `delete_vessel_collapses_opposite_neighbours` | with the flag, the two neighbours are connected |
| `insert_element_checks_accepts_and_index` | `Err` for an unaccepted element and for `at` greater than the length |
| `move_element_is_atomic_on_failure` | a refused move returns `Err` and the input body is unchanged |
| `operations_do_not_mutate_input` | the input `Body` equals its clone after every operation |

- [ ] **Step 2: Run** `cargo test -p paperdoll` — expected: fails to compile (types missing).
- [ ] **Step 3: Implement** `body.rs`, `validate.rs`, `ops.rs`. `derive_layout` is a breadth-first walk from the root assigning `top` = y−1, `bottom` = y+1, `left` = x−1, `right` = x+1, as in `protocol.ts` lines 223–320.
- [ ] **Step 4: Run** `cargo test -p paperdoll` — expected: all pass.
- [ ] **Step 5: Commit** (`feat(paperdoll): kernel types, laws and operations`)

---

### Task 3: paperdoll JSON writer

**Files:**
- Create: `crates/paperdoll/src/json.rs`; modify `lib.rs`
- Test: `crates/paperdoll/tests/json.rs`, `crates/paperdoll/tests/schema.mjs`

**Interfaces:**
- Produces:

```rust
#[derive(Clone, Debug, PartialEq)]
pub enum Json { Null, Bool(bool), Int(i64), Str(String), Arr(Vec<Json>), Obj(Vec<(String, Json)>) }
impl Json { pub fn write(&self, out: &mut String); pub fn to_string(&self) -> String; }
pub fn document_to_json(body: &Body) -> Json;   // {"protocol":"paper-doll/v3","body":{...}}
```

No floats: the kernel never needs them and fold3 cannot store them. Object keys keep insertion order. Absent optional fields (`type`, `id`, `data`, `body`, `accepts`, empty `ports`, empty `contains`) are omitted, matching the TypeScript shapes.

- [ ] **Step 1: Write failing tests.**
  - `strings_are_escaped`: `Json::Str("a\"b\\c\n\u{1}".into()).to_string()` equals `"a\"b\\c\n\u0001"` written as a JSON string literal.
  - `integers_and_nesting`: `Obj([("a", Arr([Int(-3), Null, Bool(true)]))])` writes `{"a":[-3,null,true]}`.
  - `document_shape`: a two-vessel body writes a document whose top-level keys are exactly `protocol`, `body`; `body` has `root`, `vessels`; ports are written as `{"top":{"vessel":"neck","side":"bottom"}}`.
  - `omits_absent_fields`: a vessel with no elements and no ports writes `{}`.
- [ ] **Step 2: Run** `cargo test -p paperdoll --test json` — expected: fail.
- [ ] **Step 3: Implement** `json.rs`.
- [ ] **Step 4: Add the schema check.** `tests/schema.mjs` reads a JSON file path from argv and validates it against `.reference/paperdoll/schema/paper-doll-v3.schema.json` with a small hand-written checker for the subset that schema uses (types, `required`, `additionalProperties: false`, `enum`, `pattern`, `$ref`/`$defs`). A Rust test `matches_published_schema` writes a sample document to a temp file and runs `node tests/schema.mjs <file>`, asserting exit status 0; it is skipped with a printed note if `.reference/` is absent.
- [ ] **Step 5: Run** `cargo test -p paperdoll` — expected: all pass.
- [ ] **Step 6: Commit** (`feat(paperdoll): JSON writer`)

---

### Task 4: kit: HTTP, WebSocket and serve loop

Lift from `.reference/flowerpanel-gallery/kit/src/`: `http.rs`, `ws.rs`, `deflate.rs`, and from `lib.rs` only `data_dir`, `listen`, `Sockets`, `serve`, `connection`, `build`. Drop `identity`, `inspect`, `keyboard`, `sound`, `stats`, `live`, the page shell, style sheet, font, and every `fold` import.

**Files:**
- Create: `crates/kit/src/http.rs`, `ws.rs`, `deflate.rs`; modify `lib.rs`
- Test: `crates/kit/tests/serve.rs` (the unit tests inside the lifted files come along)

**Interfaces:**
- Produces:

```rust
pub mod http;    // Request { method, path, .. }, Response::{html,text,file,not_found}, fnv
pub mod ws;      // wants(headers) -> Option<Offer>, Socket::accept, Socket::recv -> Option<Message>, Socket::outbox, Outbox::{text, raw, send}, Message::{Text, Binary, Pong}, Frame
pub fn data_dir() -> std::io::Result<String>;          // $BOG_DATA_DIR or "data"
pub fn listen() -> std::io::Result<TcpListener>;       // 127.0.0.1:$PORT, default 8090
pub type Sockets = dyn Fn(TcpStream, &http::Request, &[(String, String)]) -> Option<TcpStream> + Send + Sync;
pub fn serve(listener: TcpListener, route: impl Fn(&http::Request, &[(String, String)]) -> http::Response + Send + Sync + 'static, sockets: Option<Box<Sockets>>) -> std::io::Result<()>;
pub fn build() -> &'static str;                         // hash of the executable
```

`serve` loses blocks' `hub` argument and the `/live/`, `/style.css` and font routes; it keeps `/healthz`. `listen` prints `serving on http://{addr}` (no app title).

- [ ] **Step 1: Write failing tests** in `tests/serve.rs`, each binding `127.0.0.1:0` and running `serve` on a thread:
  - `healthz_answers_ok`: `GET /healthz` returns status 200 and body `ok\n`.
  - `routes_reach_the_app`: a route returning `Response::text("hi".into())` for `/x` is served; an unknown path returns 404.
  - `socket_round_trip`: a `sockets` closure accepts `/ws`, echoes each text message; a raw client performs the handshake, sends a masked text frame `ping`, and reads back `ping`.
- [ ] **Step 2: Run** `cargo test -p kit` — expected: fail to compile.
- [ ] **Step 3: Lift and trim** the files as described.
- [ ] **Step 4: Run** `cargo test -p kit` — expected: the three tests and the lifted unit tests pass.
- [ ] **Step 5: Commit** (`feat(kit): http, websocket and serve loop lifted from blocks`)

---

### Task 5: fold3 schema and tuning

**Files:**
- Create: `game/src/schema.rs`, `game/src/tuning.rs`
- Test: inline `#[cfg(test)]` modules

**Interfaces:**
- Produces (all row types derive `Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Codec`):

```rust
pub type BodyId = u32;            // 1 = player, 2 = clone
pub type PartIx = u8;             // index into anatomy::PARTS
#[repr(u8)] pub enum Tissue { Skin, Fat, Muscle, Bone, Nerve, Brain, Heart, Lung, Gut, Armor }
#[repr(u8)] pub enum VoxelState { Intact, Crushed }
pub struct VoxelKey { pub body: BodyId, pub part: PartIx, pub x: i16, pub y: i16, pub z: i16 }
pub struct VoxelRow { pub tissue: Tissue, pub state: VoxelState }
pub struct BodyRow { pub name: String, pub root: PartIx }
pub struct ElementRow { pub kind: String, pub ty: String, pub id: String }

#[derive(Schema)]
pub struct Arena {
    pub bodies:   Table<BodyId, BodyRow>,
    pub ports:    Table<(BodyId, PartIx, u8), PartIx>,          // (body, part, side 0..4 in Side::ALL order) -> neighbour; both directions stored
    pub elements: Table<(BodyId, PartIx, u16), ElementRow>,     // (body, part, position in contains)
    pub voxels:   Table<VoxelKey, VoxelRow>,
    pub baseline: Table<(BodyId, PartIx, Tissue), u32>,         // voxel count at spawn
    pub tuning:   Table<String, i64>,                           // thousandths
    #[view] pub intact: MapView<(BodyId, PartIx, Tissue), i64>, // count of voxels with state Intact
}
pub const SCHEMA_VERSION: u64 = 1;
pub fn open(dir: &str) -> fold3::Result<Db<Arena>>;   // Arena::open(dir).version(SCHEMA_VERSION).build()
pub fn memory() -> Db<Arena>;                         // for tests
```

```rust
// tuning.rs
pub struct Knob { pub key: &'static str, pub default: i64, pub min: i64, pub max: i64 }
pub const KNOBS: &[Knob];
pub fn effective(db: &Db<Arena>) -> Vec<(String, i64)>;                 // every knob: stored value, else default
pub fn set(db: &Db<Arena>, key: &str, value: i64) -> Result<(), String>;  // Err for unknown key or out of bounds
pub fn reset(db: &Db<Arena>) -> fold3::Result<()>;                      // clears the table
```

Knobs (thousandths; `move.*` map onto `Move.C` fields in Task 8):

| key | default | min | max |
|---|---|---|---|
| `move.sv_gravity` | 27500 | 1000 | 100000 |
| `move.sv_maxspeed` | 8000 | 500 | 40000 |
| `move.sv_accelerate` | 10000 | 0 | 100000 |
| `move.sv_airaccelerate` | 100000 | 0 | 1000000 |
| `move.sv_friction` | 4000 | 0 | 50000 |
| `move.sv_stopspeed` | 2500 | 0 | 20000 |
| `move.JUMP_HEIGHT` | 1200 | 100 | 10000 |
| `move.BOOST_SPEED` | 40000 | 1000 | 200000 |
| `move.BOOST_MS` | 225000 | 20000 | 2000000 |
| `move.BOOST_EXIT` | 13000 | 0 | 100000 |
| `move.BOOST_COOLDOWN` | 2600000 | 0 | 30000000 |
| `move.TAP_MS` | 250000 | 50000 | 1000000 |
| `cam.fov_deg` | 90000 | 40000 | 130000 |
| `cam.third_back` | 3000 | 500 | 10000 |
| `cam.third_up` | 600 | -1000 | 5000 |
| `cam.sensitivity` | 2500 | 100 | 20000 |

For the fold3 API, read `../fold3/tests/shop.rs` (schema, `Declare`, grouped `count`, `subscribe`) and `../fold3/src/schema/mod.rs` (module docs). The `intact` view is `voxels` filtered to `Intact`, keyed by `(body, part, tissue)`, counted.

- [ ] **Step 1: Write failing tests.**
  - `intact_counts_follow_voxels`: insert three `Intact` bone voxels and one `Crushed` bone voxel for `(1, 0)`; `intact.get(&(1, 0, Tissue::Bone))` is `Some(3)`. Remove one intact voxel; it is `Some(2)`.
  - `effective_uses_defaults_when_empty`: on a fresh database, `effective` returns 16 entries and `move.sv_gravity` is 27500.
  - `stored_value_wins`: after `set(db, "move.sv_gravity", 20000)`, `effective` gives 20000.
  - `set_rejects_unknown_key`: `set(db, "move.nope", 1)` is `Err` and the table is empty.
  - `set_rejects_out_of_bounds`: `set(db, "move.sv_gravity", -5)` and `set(db, "move.sv_gravity", 100001)` are `Err`; the effective value is unchanged.
  - `reset_restores_defaults`: after a `set` then `reset`, `effective` gives 27500.
- [ ] **Step 2: Run** `cargo test -p duel` — expected: fail.
- [ ] **Step 3: Implement** `schema.rs` and `tuning.rs`.
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Commit** (`feat(game): fold3 schema and tuning`)

---

### Task 6: Anatomy, voxel generation, spawning and export

**Files:**
- Create: `game/src/anatomy.rs`, `game/src/voxels.rs`, `game/src/bodies.rs`
- Test: inline `#[cfg(test)]` modules

**Interfaces:**
- Consumes: Task 2 kernel, Task 3 `document_to_json`, Task 5 schema.
- Produces:

```rust
// anatomy.rs
pub enum Shape { Capsule { rx: i32, rz: i32, len: i32 }, Ellipsoid { rx: i32, ry: i32, rz: i32 }, Box { hx: i32, hy: i32, hz: i32 } }   // mm
pub struct Part { pub id: &'static str, pub rig_parent: Option<PartIx>, pub pivot: [i32; 3], pub shape: Shape, pub centre: [i32; 3], pub nerve: bool }
pub const PARTS: [Part; 16];                 // order as listed in Global Constraints
pub fn part_ix(id: &str) -> Option<PartIx>;
pub fn body() -> paperdoll::Body;            // root "torso"; built with insert_vessel/connect/insert_element
pub fn anatomy_json() -> paperdoll::Json;    // [{"id","parent","pivot":[x,y,z]}...] for the client rig

// voxels.rs
pub const VOXEL_MM: i32 = 25;
pub fn fill(part: &Part) -> Vec<((i16, i16, i16), Tissue)>;   // deterministic, sorted by coordinate

// bodies.rs
pub const PLAYER: BodyId = 1;
pub const CLONE: BodyId = 2;
pub fn spawn(db: &Db<Arena>, body: BodyId, name: &str) -> fold3::Result<()>;   // one transaction; replaces any existing rows for that body
pub fn ensure_spawned(db: &Db<Arena>) -> fold3::Result<()>;                    // spawns PLAYER and CLONE only if `bodies` is empty
pub fn export(db: &Db<Arena>, body: BodyId) -> Option<paperdoll::Json>;        // a paper-doll/v3 document
```

Geometry conventions:
- `pivot` is where the part hinges, in millimetres, in the **rig parent's** frame (for the rig root, `hips`, in the body frame with the floor at y = 0). `centre` is the shape's centre in the part's own frame. y is up, x is the body's left (+) to right (−), z is forward (+).
- A voxel at integer `(x, y, z)` occupies the cube centred at `(x, y, z) × 25 mm` in the part's frame.
- Rest pose: standing, arms straight down.

Parts (mm). These are starting proportions; adjust to match `docs/superpowers/specs/assets/body-reference.webp` as long as the tests hold:

| part | rig parent | pivot | shape | centre |
|---|---|---|---|---|
| hips | none | 0, 950, 0 | Box 170×90×110 (half-extents) | 0, 0, 0 |
| torso | hips | 0, 90, 0 | Box 180×260×115 | 0, 260, 0 |
| neck | torso | 0, 520, 0 | Capsule rx 55, rz 55, len 80 | 0, 40, 0 |
| head | neck | 0, 80, 0 | Ellipsoid 95×120×105 | 0, 120, 0 |
| upper-left-arm | torso | 225, 470, 0 | Capsule 50, 50, 290 | 0, −145, 0 |
| lower-left-arm | upper-left-arm | 0, −290, 0 | Capsule 42, 42, 260 | 0, −130, 0 |
| left-hand | lower-left-arm | 0, −260, 0 | Box 45×50×20 | 0, −50, 0 |
| left-fingers | left-hand | 0, −100, 0 | Box 40×40×15 | 0, −40, 0 |
| left-leg | hips | 95, −60, 0 | Capsule 75, 75, 760 | 0, −380, 0 |
| left-foot | left-leg | 0, −760, 0 | Box 50×50×125 | 0, −50, 60 |

Right-side parts mirror the left in x. A capsule's long axis is y, centred on `centre`.

Paperdoll structure: ports exactly as `COMBATANT_DOCUMENT` in `.reference/paperdoll-viewer/src/sample-document.ts` (around line 611 onward), without its `pool` vessel. Each vessel `accepts` `{kind:"tissue"}` and `{kind:"item"}`, and contains one element per tissue present in that part, outermost first, as `{kind:"tissue", ty:<tissue name lowercase>, id:<same>}`.

Tissue rules for `fill`, by depth `d` in voxels from the shape's surface (d = 0 is the outermost voxel):
- d = 0: Skin. d = 1: Fat. Deeper: Muscle, except as below.
- Limbs, neck, hands, fingers, feet: voxels within 20 mm (hands, fingers, feet: 12 mm) of the long axis are Bone. If `nerve`, the single column of voxels immediately behind the bone (−z side) is Nerve. `nerve` is false for fingers and feet.
- Head: voxels at d = 2 are Bone (skull); everything deeper is Brain.
- Torso: voxels at d = 2 in the upper two thirds are Bone (ribs). Inside: Heart is a sphere of radius 45 mm at (20, 380, 20); Lungs are two ellipsoids 55×90×60 at (±85, 370, 0); everything else inside below y = 260 is Gut; the rest Muscle. A Nerve column runs up the back (the spine's cord) with Bone on either side of it.
- Hips: Bone within 40 mm of the x axis through the centre; Gut elsewhere inside.

- [ ] **Step 1: Write failing tests.**
  - `anatomy_body_is_valid_paperdoll`: `paperdoll::validate(&anatomy::body())` is empty; it has 16 vessels and root `torso`.
  - `fill_is_deterministic`: `fill(&PARTS[i])` called twice is equal, for every part.
  - `every_part_has_skin_and_bone`: every part's fill contains both.
  - `nerve_presence_follows_flag`: fill contains Nerve exactly when `part.nerve`.
  - `organs_are_where_expected`: head contains Brain; torso contains Heart, Lung and Gut; no other part contains Brain, Heart or Lung.
  - `surface_is_skin`: in `left-leg`, every voxel with a missing face-neighbour is Skin.
  - `body_size_is_in_range`: the total over all parts is between 4,000 and 9,000.
  - `rest_pose_height`: walking pivots from `hips` up through `head`, the top of the head is between 1,700 and 1,900 mm; the bottom of a foot is within 40 mm of 0.
  - `spawn_writes_everything`: after `spawn(db, 1, "player")` on a memory database, `voxels` holds exactly the summed fill count for body 1, `baseline` sums to the same, `ports` has two rows per connection (30 rows for 15 connections), and `intact` equals `baseline` for every key.
  - `spawn_replaces`: spawning body 1 twice leaves the same row counts as once.
  - `ensure_spawned_is_idempotent`: calling it twice leaves exactly two rows in `bodies`. (Review Focus 1.)
  - `survives_reopen`: open a database in a temp dir, `ensure_spawned`, `tuning::set(.., "move.sv_gravity", 20000)`, close; reopen and `ensure_spawned`: still two bodies, same voxel count, gravity still 20000. (Review Focus 1.)
  - `export_is_valid_paperdoll`: `export(db, 1)` writes a document that passes `tests/schema.mjs` from Task 3 (same skip rule), and each tissue element's `data` is `{"integrity": n, "max": n}` with n equal to the baseline count.
  - `stale_data_is_reported`: write a file of garbage bytes where fold3's manifest should be in a temp dir, call `schema::open`, and assert it returns `Err` (no panic). (Review Focus 5; the message is added in Task 7.)
- [ ] **Step 2: Run** `cargo test -p duel` — expected: fail.
- [ ] **Step 3: Implement** the three modules. `export` rebuilds a `paperdoll::Body` from `ports` and `elements`, sets each tissue element's `data` from `intact` and `baseline`, and runs `validate` before writing.
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Commit** (`feat(game): anatomy, voxel bodies, spawn and paperdoll export`)

---

### Task 7: Wire format, session, page and server

**Files:**
- Create: `game/src/wire.rs`, `game/src/session.rs`, `game/src/page.rs`; modify `game/src/main.rs`
- Test: `game/tests/server.rs`

**Interfaces:**
- Consumes: kit (Task 4), schema and tuning (Task 5), bodies and anatomy (Task 6).
- Produces the protocol the client tasks rely on.

Server to client:

| Frame | Layout |
|---|---|
| Text `anatomy\n<json>` | `anatomy::anatomy_json()`, once on connect |
| Text `tuning\n<key> <value>\n…` | every knob's effective value, on connect and after any tuning change |
| Binary, first byte `1` | body snapshot: `u32` body id, `u32` count, then per voxel `u8 part, i8 x, i8 y, i8 z, u8 tissue, u8 state` (little-endian; 6 bytes each). One frame per body, on connect |
| Binary, first byte `2` | voxel changes: `u32` body id, `u32` count, then per change the same 6 bytes with state `255` meaning removed. Sent for every commit that touches `voxels` |
| Text `error\n<message>` | a refused client request |

Client to server (text): `set <key> <value>` and `reset-tuning`.

```rust
// wire.rs
pub fn snapshot(body: BodyId, voxels: &[(VoxelKey, VoxelRow)]) -> Vec<u8>;
pub fn changes(body: BodyId, changes: &[(VoxelKey, Option<VoxelRow>)]) -> Vec<u8>;
pub fn tuning(values: &[(String, i64)]) -> String;
pub enum ClientMsg { Set(String, i64), ResetTuning }
pub fn parse(line: &str) -> Result<ClientMsg, String>;

// session.rs
pub fn run(db: Arc<Db<Arena>>, stream: TcpStream, offer: &kit::ws::Offer);

// page.rs
pub fn page() -> kit::http::Response;      // GET /
pub fn game_js() -> kit::http::Response;   // GET /game.js : client files concatenated in File Structure order
```

Routes: `/` page, `/game.js`, `/ws` socket, `/body/<id>.json` paperdoll export, `/healthz` from kit. The page is a full-window `<canvas id="world">` and `<script src="/game.js?v=<hash>">`, where the hash is `kit::http::fnv` of the script. Client files are embedded with `include_str!`.

`session::run` takes its `voxels` and `tuning` subscriptions and its snapshot inside one `db.read`, so nothing is missed between them, then forwards commits on a thread until the socket closes.

`main`: `kit::data_dir()`, `schema::open("<data>/arena")`; on `Err`, print `could not open data/arena: <error>. If the stored format has changed, delete data/arena and start again.` and exit with status 1. Then `ensure_spawned`, `kit::serve`.

- [ ] **Step 1: Write failing tests** in `tests/server.rs`, each starting the server parts on `127.0.0.1:0` with a memory database (factor `main` so a `fn app(db) -> (route, sockets)` can be reused):
  - `snapshot_layout`: `wire::snapshot(1, &[one voxel at part 3, (−2, 5, 1), Bone, Intact])` equals bytes `[1, 1,0,0,0, 1,0,0,0, 3, 0xFE, 5, 1, 3, 0]`.
  - `parse_client_messages`: `set move.sv_gravity 20000` parses to `Set`; `reset-tuning` parses; `set x`, `set x y`, empty and `fly` are `Err`.
  - `connect_gets_full_state`: a socket client receives one `anatomy` frame, one `tuning` frame with 16 lines, and two snapshot frames whose counts match the database.
  - `second_connection_gets_the_same`: a second client connecting afterwards receives the same four frames with the same counts. (Review Focus 4.)
  - `set_broadcasts_tuning`: client A sends `set move.sv_gravity 20000`; clients A and B both receive a `tuning` frame containing `move.sv_gravity 20000`.
  - `bad_set_is_refused`: `set move.sv_gravity banana` and `set move.sv_gravity -1` each produce an `error` frame to the sender only, and a following `connect` still reports 27500. (Review Focus 2.)
  - `voxel_removal_is_forwarded`: removing one voxel from the database with a client connected produces a type-2 frame with count 1 and state 255.
  - `export_route`: `GET /body/1.json` returns 200 with a body beginning `{"protocol":"paper-doll/v3"`; `/body/9.json` returns 404.
- [ ] **Step 2: Run** `cargo test -p duel --test server` — expected: fail.
- [ ] **Step 3: Implement.** Create empty placeholder files for each client script so `include_str!` compiles; later tasks fill them.
- [ ] **Step 4: Run** `cargo test -p duel` — expected: pass.
- [ ] **Step 5: Run the server.** `cargo run -p duel`, then `curl -s localhost:8090/healthz` prints `ok`.
- [ ] **Step 6: Commit** (`feat(game): wire format, session and server`)

---

### Task 8: Movement

Lift `.reference/flowerpanel-gallery/demos/blocks/src/blocks/movement.js` to `game/client/movement.js`.

**Files:**
- Create: `game/client/movement.js`, `game/client/test/load.mjs`, `game/client/test/movement.test.mjs`

**Interfaces:**
- Produces: `window.Move = { C, make, step, advance, taps, tapDown, tapUp, eye, applyTuning }`.
  - `make([x, y, z])` returns the state; `s.p` position (feet), `s.v` velocity, `s.ground`.
  - `input` is a function of the state returning `{ yaw, fwd, side, jump, boost }` (`fwd`, `side` in −1..1; `boost` is `"KeyW" | "KeyA" | "KeyS" | "KeyD" | null` for the tick a double tap fires).
  - `env` is `{ hits(p, height) -> boolean, autohop: true }`.
  - `advance(s, frameMs, input, env)` returns `{ ticks, alpha }`.
  - `applyTuning(key, value)` sets `C[key]` for keys in the Task 5 table (after the `move.` prefix, value already divided by 1000) and recomputes `C.JUMP_SPEED`.

Keep: friction, ground and air acceleration, gravity, jump with auto-hop, the swept axis move, step-up, velocity clamp, the double-tap boost dash and its taps. Remove: ducking, wall running and jumping, auto-climb, slide, the Shift air dash, movers, water, `flags`, `F`. Keep the constants in the Global Constraints unchanged.

- [ ] **Step 1: Write failing tests** (`node --test game/client/test/`), with a flat-floor `env` whose `hits` is `p[1] < 0`, plus walls where noted:
  - `runs_up_to_max_speed`: holding `fwd: 1` for 2 s, horizontal speed is within 0.05 of 8.
  - `stops_under_friction`: after releasing, speed is below 0.1 within 1 s.
  - `jump_reaches_expected_height`: a jump's highest `s.p[1]` is between 1.15 and 1.25.
  - `air_time_matches_gravity`: time from take-off to landing is between 0.55 s and 0.63 s.
  - `autohop_keeps_jumping`: holding jump for 3 s yields at least 4 landings.
  - `double_tap_boosts`: `tapDown(T, "KeyW", 0)`, `tapUp(T, "KeyW", 60)`, `tapDown(T, "KeyW", 120)` returns true on the third call; feeding `boost: "KeyW"` moves the player between 8 and 10 blocks along its facing within 300 ms.
  - `boost_has_cooldown`: a second boost 1 s later does nothing; one 2.7 s later works.
  - `walls_stop_the_player`: with `hits` also true for `|x| > 12 || |z| > 12`, running at a wall for 5 s leaves `|x|` and `|z|` at most 12.
  - `long_frame_does_not_tunnel`: `advance` with `frameMs = 5000` while running at the wall leaves the player inside it.
  - `apply_tuning_changes_feel`: after `applyTuning("JUMP_HEIGHT", 2.4)` the jump test peaks between 2.3 and 2.5.
- [ ] **Step 2: Run** `node --test game/client/test/` — expected: fail.
- [ ] **Step 3: Lift and trim** `movement.js`; write `load.mjs`.
- [ ] **Step 4: Run** — expected: pass.
- [ ] **Step 5: Commit** (`feat(client): movement lifted from blocks`)

---

### Task 9: Matrices and rig

**Files:**
- Create: `game/client/mat.js`, `game/client/rig.js`, `game/client/test/rig.test.mjs`

**Interfaces:**
- Produces:
  - `window.Mat = { identity, multiply, translate, rotateX, rotateY, rotateZ, perspective, lookAt, transformPoint, invert }`, column-major `Float32Array(16)`.
  - `window.Rig = { build(anatomy), pose(rig, state) }`.
    - `build` takes the parsed `anatomy` message and returns `{ parts: [{id, parent, pivot}], order }` with pivots in metres and `order` listing parents before children.
    - `state` is `{ pos: [x, y, z], yaw, pitch, speed, stride, air, boost }`; `stride` is distance travelled on the ground in metres.
    - `pose` returns a `Float32Array(16 * 16)`: one world matrix per part, in `anatomy` order, mapping part-frame metres to world metres.

Pose rules: the body turns with `yaw`; the head (and neck by half) pitches with `pitch`. Idle: arms rotated 12° outward. Walking and running: legs swing ±35° × min(1, speed / 8) with `sin(stride × π / 0.9)`, opposite legs in antiphase, arms swinging against the legs at half the angle. In the air: both legs tucked 20°, arms raised 25°. During a boost: the torso leans 25° toward the direction of travel.

- [ ] **Step 1: Write failing tests** using an anatomy fixture copied from the Task 6 table:
  - `rest_pose_stands_on_the_floor`: at `pos [0,0,0]`, speed 0, the left foot's origin transforms to within 0.05 of y = 0.1 and the head's origin to y between 1.5 and 1.75.
  - `children_stay_attached`: for 50 random states, each part's world origin equals its parent's matrix applied to its pivot, within 1e-4.
  - `yaw_turns_the_body`: with `yaw = π/2` the left arm's world origin moves from +x to the expected axis for a right-handed turn about y.
  - `legs_alternate`: at `speed 8`, `stride 0.45`, the two legs' rotations about x have opposite sign.
  - `all_matrices_are_finite`: for 200 random states no element is NaN or infinite.
- [ ] **Step 2: Run** `node --test game/client/test/` — expected: fail.
- [ ] **Step 3: Implement** `mat.js` and `rig.js`.
- [ ] **Step 4: Run** — expected: pass.
- [ ] **Step 5: Commit** (`feat(client): matrices and procedural rig`)

---

### Task 10: Voxel sets and network decoding

**Files:**
- Create: `game/client/voxels.js`, `game/client/net.js`, `game/client/test/voxels.test.mjs`, `game/client/test/net.test.mjs`

**Interfaces:**
- Consumes: the Task 7 wire format.
- Produces:
  - `window.Voxels = { create(), put(set, part, x, y, z, tissue, state), remove(set, part, x, y, z), exposed(set), COLORS }`.
    - `exposed(set)` returns `{ count, parts: Uint8Array, positions: Int8Array (3 per voxel), colors: Uint8Array (3 per voxel) }` for voxels with at least one of six face-neighbours missing **within the same part**. Crushed voxels use the tissue colour darkened by half.
    - `COLORS` maps tissue index (Task 5 order) to `[r, g, b]`: Skin 222,184,150; Fat 240,220,130; Muscle 170,50,50; Bone 240,238,225; Nerve 250,230,60; Brain 230,160,180; Heart 120,10,20; Lung 220,130,140; Gut 150,100,70; Armor 140,145,155.
    - `set.dirty` is true after any `put` or `remove` and cleared by `exposed`.
  - `window.Net = { decode(data), connect(url, handlers) }`.
    - `decode` takes a string or `ArrayBuffer` and returns one of `{type:"anatomy", parts}`, `{type:"tuning", values: Map}`, `{type:"snapshot", body, voxels:[{part,x,y,z,tissue,state}]}`, `{type:"changes", body, changes:[…, removed: boolean]}`, `{type:"error", message}`.
    - `connect` opens the socket with `binaryType = "arraybuffer"`, calls `handlers[type](msg)`, reconnects after 1 s on close, and returns `{ send(text) }`.

- [ ] **Step 1: Write failing tests.**
  - `solid_cube_shows_only_its_shell`: a 3×3×3 block in one part gives `exposed().count === 26`.
  - `a_hole_reveals_the_inside`: removing the centre of one face gives 26 again, and the block's centre voxel is now in the result.
  - `parts_do_not_hide_each_other`: two adjacent single voxels in different parts are both exposed.
  - `crushed_is_darker`: a crushed bone voxel's colour is `[120, 119, 112]`.
  - `dirty_flag`: true after `put`, false after `exposed`, true after `remove`.
  - `decodes_snapshot`: the 15 bytes from Task 7's `snapshot_layout` test decode to body 1 and one voxel `{part:3, x:-2, y:5, z:1, tissue:3, state:0}`.
  - `decodes_changes`: a type-2 frame with state 255 decodes with `removed: true`.
  - `decodes_tuning`: `"tuning\nmove.sv_gravity 27500\ncam.fov_deg 90000"` gives a map with those two numeric entries.
  - `unknown_frames_are_ignored`: `decode("wat\n")` and a binary frame with first byte 9 return `null`.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected: pass.
- [ ] **Step 5: Commit** (`feat(client): voxel sets and message decoding`)

---

### Task 11: Input

**Files:**
- Create: `game/client/input.js`, `game/client/test/input.test.mjs`

**Interfaces:**
- Consumes: `Move.taps`, `Move.tapDown`, `Move.tapUp`.
- Produces: `window.Input = { create(), keyDown(i, code, t, repeat), keyUp(i, code, t), mouse(i, dx, dy, sensitivity), releaseAll(i), sample(i), attach(i, canvas) }`.
  - State `i` holds `yaw`, `pitch`, `third` (boolean), `panel` (boolean), `locked`.
  - `sample(i)` returns `{ yaw, fwd, side, jump, boost }` for the movement step and clears `boost`.
  - Keys: `KeyW/KeyS` forward and back, `KeyA/KeyD` strafe, `Space` jump, `KeyV` toggles `third`, `Backquote` toggles `panel`. A double tap of a move key (per `Move.tapDown`) sets `boost` to that key's code.
  - `mouse` adds `dx × sensitivity / 1000` to yaw and the same for pitch, clamped to ±1.55.
  - `attach` wires DOM events: click requests pointer lock (unless the panel is open); `pointerlockchange` to unlocked, window `blur`, and `visibilitychange` to hidden all call `releaseAll`; opening the panel exits pointer lock.

- [ ] **Step 1: Write failing tests** (pure functions only; `attach` is exercised in Task 13):
  - `wasd_maps_to_axes`: W down gives `fwd 1`; W and S down gives 0; A down gives `side −1`.
  - `key_repeat_is_not_a_tap`: `keyDown(i, "KeyW", t, true)` never produces a boost.
  - `double_tap_sets_boost_once`: down at 0, up at 60, down at 120 gives `sample().boost === "KeyW"`, and the next `sample().boost` is `null`.
  - `release_all_clears_held_keys`: with W and Space held, after `releaseAll` `sample()` gives `fwd 0`, `jump false`. (Review Focus 3.)
  - `pitch_is_clamped`: a large `dy` leaves pitch at 1.55.
  - `v_toggles_camera`, `backquote_toggles_panel`.
- [ ] **Step 2: Run** — expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — expected: pass.
- [ ] **Step 5: Commit** (`feat(client): input`)

---

### Task 12: Renderer, camera and frame loop

**Files:**
- Create: `game/client/render.js`, `game/client/main.js`

**Interfaces:**
- Consumes: `Mat`, `Rig`, `Voxels`, `Net`, `Input`, `Move`.
- Produces: `window.Render = { create(canvas), setBody(r, bodyId, exposed), draw(r, frame) }`, where `frame` is `{ view, proj, bodies: [{ id, bones: Float32Array(256), hide: Set<partIndex> }] }`. `main.js` assigns nothing and starts the game on load.

Requirements:
- **Voxels:** WebGL2, one instanced draw per body. Per-instance attributes: part index, position (3 × int8), colour (3 × uint8). The vertex shader picks the bone from a `mat4[16]` uniform and places a 25 mm cube at `position × 0.025`. Flat shading from the cube face normal with one fixed light and an ambient term of at least 0.45, so tissue colours stay readable in shadow.
- **Arena:** a 24 × 24 m floor centred on the origin with walls 4 m high. The floor carries a 1 m grid drawn in the fragment shader, so speed can be judged.
- **Collision:** `env.hits(p, h)` is `p[1] < 0 || |p[0]| > 11.6 || |p[2]| > 11.6`.
- **Bodies:** the player starts at (0, 0, −4) facing +z; the clone stands idle at (0, 0, 4) facing −z.
- **Camera:** first person at the head's world origin plus 0.08 m up, looking along yaw and pitch, with the player's `head` and `neck` parts hidden. Third person looks at the same point from `cam.third_back` metres behind along the view direction and `cam.third_up` above, pulled in if it would leave the arena. Field of view from `cam.fov_deg`. Mouse sensitivity from `cam.sensitivity`.
- **Loop:** each frame, `Move.advance` with the input sample, interpolate position by `alpha` between `s.prev` and `s.p`, accumulate `stride` while on the ground, pose both rigs, re-upload a body's instances only when its voxel set is dirty, and draw.
- **Messages:** `anatomy` builds the rig; `snapshot` replaces a body's voxel set; `changes` applies puts and removes; `tuning` calls `Move.applyTuning` for `move.*` keys and stores `cam.*` values.
- **Before the first snapshot,** draw the arena only.
- **Resize:** the canvas tracks the window size and device pixel ratio.

- [ ] **Step 1: Implement** `render.js` and `main.js`.
- [ ] **Step 2: Run the JavaScript tests** (`node --test game/client/test/`) — expected: still pass.
- [ ] **Step 3: Verify in a browser.** `cargo run -p duel`, open `http://localhost:8090`. Check each of these and record what you saw:
  - Two voxel figures stand facing each other; skin-coloured surfaces, no holes at rest.
  - Click locks the pointer; mouse looks around; WASD moves; Space jumps; double-tapping a direction dashes.
  - `V` switches between first and third person; in first person the player's own head is not in the way; in third person the legs swing while running and tuck in the air.
  - Running into a wall stops the player.
  - The browser console has no errors.
- [ ] **Step 4: Commit** (`feat(client): renderer, camera and frame loop`)

---

### Task 13: Tuning panel

**Files:**
- Create: `game/client/panel.js`; modify `game/client/main.js`

**Interfaces:**
- Consumes: `Net` (`send`), the `tuning` message, `Input` (`panel` flag).
- Produces: `window.Panel = { create(send), update(panel, values), setOpen(panel, open) }`.

Requirements:
- A plain HTML overlay on the right edge, hidden by default, shown while `Input`'s `panel` flag is set. Opening it exits pointer lock; closing it does not re-lock (the next click on the canvas does).
- One row per knob: the key as a label and a number field showing the value divided by 1000.
- Committing a field (Enter or blur) sends `set <key> <round(value × 1000)>`. A field that is empty or not a number is restored to the last value from the server and sends nothing.
- A "Reset to defaults" button sends `reset-tuning`.
- A `tuning` message updates every field except the one being edited.
- An `error` message shows its text in a line at the top of the panel until the next successful change.
- Keys typed into a field do not move the player.

- [ ] **Step 1: Implement** `panel.js` and wire it in `main.js`.
- [ ] **Step 2: Verify in a browser.** With the server running:
  - Backquote opens the panel and frees the pointer; typing in a field does not move the player.
  - Setting `move.JUMP_HEIGHT` to `3` and pressing Enter makes the next jump visibly higher without reloading.
  - Entering `banana` restores the old value; entering `-5` for `move.sv_gravity` shows an error line and the value returns to what it was. (Review Focus 2.)
  - Opening a second tab shows the changed value there too.
  - Stop the server, start it again, reload: the changed value is still set. "Reset to defaults" restores 1.2. (Review Focus 1.)
  - Hold W, press Escape to release the pointer: the player stops. (Review Focus 3.)
- [ ] **Step 3: Run everything.** `cargo test --workspace && node --test game/client/test/` — expected: all pass.
- [ ] **Step 4: Commit** (`feat(client): live tuning panel`)

---

### Task 14: Stage review hand-off

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`**: what this is in three sentences, how to run it (`cargo run -p duel`, then open `http://localhost:8090`), the controls (WASD, Space, double-tap to dash, V camera, backquote tuning), how to clear stored state (`rm -rf data/arena`), how to run the tests, and a link to the design.
- [ ] **Step 2: Verify the paperdoll export end to end.** With the server running, `curl -s localhost:8090/body/1.json > /tmp/body.json && node crates/paperdoll/tests/schema.mjs /tmp/body.json` exits 0.
- [ ] **Step 3: Commit** (`docs: readme for stage 1`)
- [ ] **Step 4: Stop.** Stage 1 is reviewed by the owner playing it before stage 2 is planned.
