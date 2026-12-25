//! The arena (project 10, slice 1): the place as a plan of blocks.
//!
//! The plan is data, `game/models/place.txt` (its header says the lines):
//! the field's earth, the keep and the pieces in the field, each a box (or
//! a stair's steps) tiled with blocks of one material. This module reads
//! it and builds the blocks; the page builds the same blocks from the same
//! text (`game/client/place.js`), which the server sends it in the `place`
//! frame ([`frame`]), so the two share one source. Both follow the same
//! integer rules and both test suites pin the same [`Built::digest`].
//!
//! Stored as the plan plus changes: the plan is built the same every time;
//! what a fight changes of it is kept by block number in the
//! `place_changes` table (no change is made in this slice). A plan change is
//! a format bump.
//!
//! The server is the authority for damage, and knows the heights: a body's
//! reported place is held to what the place allows ([`hold`]): inside the
//! field, not in a block, not under the ground, and not risen faster than
//! a body climbs. Arrows and thrown things land on the surfaces
//! ([`ground_at`]) and inside the field ([`in_room`]).

use std::sync::OnceLock;

/// Where the field's plan lives, for messages.
pub const PLAN_FILE: &str = "game/models/place.txt";
const PLAN: &str = include_str!("../models/place.txt");
/// The ladder, slice 1: the ring (`game/models/ring.txt`), the server's
/// place unless started with `DUEL_PLACE=field`.
pub const RING_FILE: &str = "game/models/ring.txt";
const RING: &str = include_str!("../models/ring.txt");

/// (Deathmatch, slice 1) the hall (`game/models/hall.txt`): the
/// deathmatch's arena, walkable in the duel with `DUEL_PLACE=hall`.
/// (2026-12-19) A floor of the Tower, the King's Guard's on floor 12: the
/// court on its island in the moat (`hall.txt`), then the bridges, the
/// barracks, the outer yard, the Tower's wall and the torn ceiling round it
/// and its `tower-floor` anchor (`hall-floor.txt`, written by
/// tools/hall-floor.py).
pub const HALL_FILE: &str = "game/models/hall.txt";
const HALL: &str = concat!(include_str!("../models/hall.txt"), include_str!("../models/hall-floor.txt"));

/// (The gun range, slice 1) the range (`game/models/range.txt`): the ring's
/// loop in a long lane with cover, for gunfights; its own arenas
/// (`{data}/arenas-range`), a page's choice whatever `DUEL_PLACE` chose.
pub const RANGE_FILE: &str = "game/models/range.txt";
const RANGE: &str = include_str!("../models/range.txt");

/// (Shellshock) the yard: the guns-only match's own place, played as the
/// hall is ([`is_hall`]). (2026-12-19) A floor of the Tower: the wheel
/// (`game/models/yard-wheel.txt`, written by tools/yard-wheel.py), a round
/// keep amid rings out to the Tower's arched wall, then the wall and the
/// torn ceiling round it and the `tower-floor` anchor the page draws the
/// land and the drum by (`yard-floor.txt`, written by tools/yard-floor.py),
/// then its statues (`yard-statues.txt`, written by tools/wheel-statues.py).
pub const YARD_FILE: &str = "game/models/yard-wheel.txt";
const YARD: &str = concat!(include_str!("../models/yard-wheel.txt"), include_str!("../models/yard-floor.txt"), include_str!("../models/yard-statues.txt"));

/// (The Tower's world, 2026-12-19) the Mausoleum (`game/models/crypt.txt`,
/// written by tools/crypt-floor.py): the second melee deathmatch floor,
/// floor 13, the Pillar Hall of the dead; the melee match takes it and
/// the hall in turn (`dm`).
pub const CRYPT_FILE: &str = "game/models/crypt.txt";
const CRYPT: &str = include_str!("../models/crypt.txt");

/// (Beasts, slice 1) the meadow (`game/models/meadow.txt`): an open field
/// to walk among the creatures, a mode of its own; its own arenas
/// (`{data}/arenas-meadow`), a page's choice whatever `DUEL_PLACE` chose.
pub const MEADOW_FILE: &str = "game/models/meadow.txt";
const MEADOW: &str = include_str!("../models/meadow.txt");

/// (The tower greybox) the tower (`game/models/tower.txt`, written by
/// tools/tower-plan.py): the tower's drum up to the cloud deck's top, to
/// walk; its own arenas (`{data}/arenas-tower`). (The root city, slice 1)
/// its text runs on into the root city at its foot (`tower-city.txt`,
/// written by tools/tower-city.mjs from the root city's diorama), which
/// uses the base's materials. (The Tower's world, 2026-12-19) The Pit, the
/// ring sunk into the town's south quarter (`tower-pit.txt`, written by
/// tools/tower-pit.py; tools/tower-city.mjs carves its basin). (2026-12-20)
/// The Shooting Gallery, the crews' night gun yard in the Rag Warren
/// (`tower-gallery.txt`, written by tools/tower-gallery.py;
/// tools/tower-city.mjs carves its block). (2026-12-23) The inn on Hall
/// Square (`tower-inn.txt`, written by tools/tower-inn.py;
/// tools/tower-city.mjs clears its ground); after the others, so its
/// mechanisms come after the ones already kept. (2026-12-24) The smithy, the
/// outfitter's, the healer's, the buyer's and the Hall (`tower-smithy.txt`,
/// `tower-outfitter.txt`, `tower-healer.txt`, `tower-buyer.txt`,
/// `tower-hall.txt`, tools of the same names); the crews' house at the Shooting Gallery
/// (`tower-gallery-house.txt`). (2026-12-23) The town's wear
/// and ornament (`tower-worn.txt`, written by tools/tower-worn.py from the
/// other files' walls), then what a city thousands of years old has mended,
/// hung out and left about on every other front and empty lot seen from a way
/// (`tower-lived.txt`, tools/tower-lived.py). (2026-12-25) The old words'
/// stones and the sunk road (`tower-words.txt`, tools/tower-words.py); last,
/// so no block already kept changes its number.
pub const TOWER_FILE: &str = "game/models/tower.txt";
const TOWER: &str = concat!(include_str!("../models/tower.txt"), include_str!("../models/tower-city.txt"), include_str!("../models/tower-statues.txt"), include_str!("../models/tower-pit.txt"), include_str!("../models/tower-gallery.txt"), include_str!("../models/tower-inn.txt"), include_str!("../models/tower-smithy.txt"), include_str!("../models/tower-outfitter.txt"), include_str!("../models/tower-healer.txt"), include_str!("../models/tower-buyer.txt"), include_str!("../models/tower-hall.txt"), include_str!("../models/tower-gallery-house.txt"), include_str!("../models/tower-worn.txt"), include_str!("../models/tower-lived.txt"), include_str!("../models/tower-words.txt"));

/// The plans by name: the field (the arena, project 10), the ring, the
/// hall, (the gun range) the range, (Shellshock) the yard, (beasts) the
/// meadow and (the tower greybox) the tower.
pub const PLACES: [&str; 8] = ["field", "ring", "hall", "range", "yard", "meadow", "tower", "crypt"];
static CHOSEN: OnceLock<usize> = OnceLock::new(); // an index into PLACES

/// Chooses the plan the server builds, by name ([`PLACES`]), before the
/// first [`get`]: false when the name is unknown or a plan is already
/// chosen. Never called (every test), the field.
pub fn choose(name: &str) -> bool {
    let Some(i) = PLACES.iter().position(|p| *p == name) else {
        return false;
    };
    CHOSEN.set(i).is_ok()
}

// (Deathmatch, slice 3) A place per thread: the deathmatch's store plays in
// the hall whatever `DUEL_PLACE` chose, in the same process as the duel's
// arenas. Every thread that works on the deathmatch's store runs with the
// hall set here ([`Here`], [`spawn`]); every other thread reads the
// process's choice. So the plan's ~70 readers ([`get`], [`is_ring`],
// [`is_hall`]) stay as they were and each store meets only its own plan.
thread_local! {
    static HERE: std::cell::Cell<Option<usize>> = const { std::cell::Cell::new(None) };
}

/// The place this thread plays in: its own ([`Here`]), else the process's.
fn current() -> usize {
    HERE.with(|h| h.get()).unwrap_or_else(|| CHOSEN.get().copied().unwrap_or(0))
}

/// The index in [`PLACES`] of place `name`.
pub fn index_of(name: &str) -> Option<usize> {
    PLACES.iter().position(|p| *p == name)
}

/// While held, this thread plays in place `PLACES[i]`; let go, as before.
pub struct Here(Option<usize>);

impl Here {
    pub fn set(i: usize) -> Here {
        Here(HERE.with(|h| h.replace(Some(i))))
    }
}

impl Drop for Here {
    fn drop(&mut self) {
        HERE.with(|h| h.set(self.0));
    }
}

/// `std::thread::spawn`, the new thread playing in this thread's place.
pub fn spawn<F: FnOnce() + Send + 'static>(f: F) -> std::thread::JoinHandle<()> {
    spawn_with(std::thread::Builder::new(), f)
}

/// Like `spawn`, with a stable role for per-thread CPU and scheduler profiles.
pub(crate) fn spawn_named<F: FnOnce() + Send + 'static>(name: &str, f: F) -> std::thread::JoinHandle<()> {
    spawn_with(std::thread::Builder::new().name(name.to_owned()), f)
}

fn spawn_with<F: FnOnce() + Send + 'static>(builder: std::thread::Builder, f: F) -> std::thread::JoinHandle<()> {
    let here = HERE.with(|h| h.get());
    builder.spawn(move || {
        HERE.with(|h| h.set(here));
        f()
    }).expect("could not spawn arena worker")
}

/// Whether the server plays in the ring (the ladder, slice 1); (the gun
/// range) the range is the ring's loop too, so it answers yes.
pub fn is_ring() -> bool {
    current() == 1 || current() == 3
}

/// (The gun range, slice 1) Whether this thread plays in the range.
pub fn is_range() -> bool {
    current() == 3
}

/// (Beasts, slice 1) Whether this thread plays in the meadow.
pub fn is_meadow() -> bool {
    current() == 5
}

/// (The tower greybox) Whether this thread plays in the tower.
pub fn is_tower() -> bool {
    current() == 6
}

/// (The Tower's world, 2026-12-20: Ed's "implement the entire game loop of
/// the original arena" in the Pit) Whether the ladder runs here: in the
/// ring (and the range), and in the tower, whose Pit (the plan's
/// `pit-middle` anchor) is the ring sunk into the town.
pub fn has_ladder() -> bool {
    is_ring() || (is_tower() && get().anchor("pit-middle").is_some())
}

/// The ladder's square's middle, mm (x, z): the Pit's middle in the tower,
/// the place's middle in the ring. The ladder's rules measure from it.
pub fn ladder_middle_mm() -> [i32; 2] {
    if is_tower() {
        if let Some(a) = get().anchor("pit-middle") {
            return [a[0], a[2]];
        }
    }
    [0, 0]
}

/// (The Tower's world) Whether a spawn at `at` (x, z mm) is the ladder's:
/// anywhere in the ring; in the tower, in the Pit (a fall at the Shooting
/// Gallery brings its next opponent as before, no bell).
pub fn ladder_spawn(at: [i32; 2]) -> bool {
    if is_ring() {
        return true;
    }
    if !has_ladder() {
        return false;
    }
    let [mx, mz] = ladder_middle_mm();
    (at[0] - mx).abs() < 40_000 && (at[1] - mz).abs() < 40_000
}

/// (The gun range) The ring's square's inner faces, mm: x then z (the
/// plan's `square` anchor; the ring's 12 m square without one).
pub fn square_mm() -> [i32; 2] {
    get().anchor("square").map_or([12_000, 12_000], |a| [a[0], a[2]])
}

/// (Deathmatch, slice 1) Whether the server plays in the hall. Elsewhere
/// it plays as the field does (no ladder); its racks hang no firearms.
pub fn is_hall() -> bool {
    current() == 2 || current() == 4 || current() == 7
}

fn plan_of(i: usize) -> (&'static str, &'static str) {
    match i {
        1 => (RING, RING_FILE),
        2 => (HALL, HALL_FILE),
        3 => (RANGE, RANGE_FILE),
        4 => (YARD, YARD_FILE),
        5 => (MEADOW, MEADOW_FILE),
        6 => (TOWER, TOWER_FILE),
        7 => (CRYPT, CRYPT_FILE),
        _ => (PLAN, PLAN_FILE),
    }
}

/// mm: ground heights are rounded down to this.
pub const Q: i32 = 25;
/// mm: the index's columns.
const COL: i32 = 1000;
/// mm: a body's hull, each side of its centre (Move's 0.8 m hull).
pub const HULL_MM: i32 = 400;
/// mm: a body standing this far into a block's top is held up onto it
/// (a step taken between two reports); deeper, it is held out sideways.
pub const STEP_MM: i32 = 500;
/// The block a [`Built::digest`] is pinned at (the page's test pins the same).
pub const DIGEST: u32 = 1_141_317_881;

/// A material row.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Material {
    pub name: String,
    /// earth, stone or timber.
    pub class: String,
    pub pattern: String,
    pub rgb: [i32; 3],
    pub vary: i32,
    pub density: i32,
}

/// A `matter` row (slices 4-5): how a material's blocks take what meets
/// them (see the plan's header).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Matter {
    /// Whole units of force that take a block one level for each 100 mm
    /// of its depth along the blow: by an edge, a blunt face, a point.
    pub edge: i32,
    pub blow: i32,
    pub point: i32,
    /// What of the weapon's force marks the weapon, per mille of a stone's.
    pub wear_pm: i32,
    /// The highest level it reaches (`BlockState::GONE`: it goes).
    pub most: u8,
    /// mm/s into it at which an edge bites and lodges, a point sticks.
    pub bite_mm_s: i32,
}

/// (Hazards, slice 3) A `burn` row: how a material's blocks take fire
/// (see the plan's header). A material with no row does not burn.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Burn {
    /// The heat at which a block of it catches.
    pub catch: i32,
    /// The heat a burning block gives each block touching it, a second.
    pub heat: i32,
    /// How long a block burns, ms for each 100 mm of its least side (0:
    /// it is never used up). For oil: ms a litre burns.
    pub burn_ms: i32,
    /// The level a block burnt through is left at (1..3: char; 0: it goes).
    pub leaves: u8,
    /// The smoke a burning block gives a second, per mille of a room of
    /// 100 m³.
    pub smoke: i32,
}

/// (Hazards, slice 3) A room that holds smoke: its box (mm), the share of
/// its smoke that leaves a second (per mille) and the room its smoke rises
/// into (its index; None: the open air).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Room {
    pub name: String,
    pub b: [i32; 6],
    pub vent_pm: i32,
    pub up: Option<usize>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Ground {
    pub cell: i32,
    pub bottom: i32,
    pub lattice: i32,
    pub amp: i32,
    pub seed: i32,
    pub material: u8,
    pub material2: u8,
    pub patch: i32,
    pub share2: i32,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shape {
    Box { bond: i32 },
    Stair { dir: (usize, i32), steps: i32, rise: i32, thick: i32 },
    /// (Hazards, slice 1) separate blocks on a grid: stakes, a grate's
    /// bars; one every `pitch` mm along x and z from the box's low corner.
    Grid { pitch: (i32, i32) },
}

/// (Hazards, slice 1) A body of water laid out in the plan: its
/// footprint, its bottom, the level it rests at with the sluice open, and
/// its brim (the highest it fills), mm. (Slice 2) `shut`: the level it
/// goes to with the sluice shut (its `fill` line; `level` without one).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Basin {
    pub name: String,
    /// x0 z0 x1 z1
    pub at: [i32; 4],
    pub bottom: i32,
    pub level: i32,
    pub brim: i32,
    pub shut: i32,
}

/// (Hazards, slice 1) A stretch of the stream's course: its footprint, the
/// way the water runs (a direction in thousandths, x and z) and its speed
/// (mm/s). Data for slice 2.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Flow {
    pub name: String,
    pub at: [i32; 4],
    pub dir: [i32; 2],
    pub speed_mm_s: i32,
}

/// (Weather, slice 1) A drainage grate in the floor (a `grate` line):
/// its footprint (x0 z0 x1 z1, mm). Not a block.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Grate {
    pub name: String,
    pub at: [i32; 4],
}

/// (The yard's ladders) A volume a body climbs (a `climb` line): x0 y0 z0
/// x1 y1 z1 (mm), round a ladder's rungs. Not a block: a body whose hull
/// is in it may climb (the page's movement, `Move`), and is on something
/// there, not falling ([`Built::in_climb`], `falls::footing`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Climb {
    pub name: String,
    pub at: [i32; 6],
}

/// (Weather fix-ups, fix 9) Where the rain falling in a footprint runs to
/// (a `catch` line): its footprint (x0 z0 x1 z1, mm) and the point (x z,
/// mm: a stepped floor's lowest). Not a block: the grid's hollows in it
/// give their rain at the point, as one pool (`grid`, `rain.pool_l`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Catch {
    pub name: String,
    pub at: [i32; 4],
    pub to: [i32; 2],
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Part {
    pub name: String,
    pub material: u8,
    /// x0 y0 z0 x1 y1 z1 (a stair's: its footprint, y0 to its top step).
    pub b: [i32; 6],
    pub block: [i32; 3],
    pub shape: Shape,
    pub cut: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Plan {
    pub version: i32,
    pub field: [i32; 6],
    pub materials: Vec<Material>,
    pub ground: Option<Ground>,
    pub flats: Vec<[i32; 6]>,
    pub dips: Vec<[i32; 6]>,
    pub parts: Vec<Part>,
    pub anchors: Vec<(String, [i32; 4])>,
    /// By material (its index): its `matter` row, None without one.
    pub matter: Vec<Option<Matter>>,
    /// (Hazards, slice 1) the water's basins and the stream's course.
    pub basins: Vec<Basin>,
    pub flows: Vec<Flow>,
    /// (Weather, slice 1) the drainage grates.
    pub grates: Vec<Grate>,
    /// (The yard's ladders) the volumes a body climbs.
    pub climbs: Vec<Climb>,
    /// (Weather fix-ups, fix 9) where the rain in a footprint runs to.
    pub catches: Vec<Catch>,
    /// (Hazards, slice 3) by material (its index): its `burn` row.
    pub burn: Vec<Option<Burn>>,
    /// The rooms that hold smoke, and the parts burning from the start
    /// (never used up: braziers' coal, candles).
    pub rooms: Vec<Room>,
    pub lit: Vec<String>,
    /// (The yard's weeds, 2026-12-17) the materials whose blocks are
    /// drawn but not in the way: left out of the column index, so bodies,
    /// shots and the bots' nav pass through them (`soft <material>`).
    pub soft: Vec<u8>,
    /// (Hazards, slice 4) the mechanisms, what E does at things, the parts
    /// that hold a mechanism up, the pressure plates.
    pub mechs: Vec<MechDef>,
    pub uses: Vec<UseDef>,
    pub holds: Vec<HoldDef>,
    pub plates: Vec<PlateDef>,
}

/// (Hazards, slice 4) How a mechanism moves (see the plan's header).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MechKind {
    /// Turns about its axis without end (mrad).
    Turn,
    /// Raised or lowered (mm).
    Slide,
    /// Turns between lo and hi (mrad): doors, a trap, levers.
    Hinge,
    /// A pendulum hung from its pivot (mrad of swing).
    Swing,
}

/// (Hazards, slice 4) What moves a mechanism.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Driver {
    /// Its own pose, set by what is done to it.
    Own,
    /// It turns while the race runs (the mill's wheel).
    Water,
    /// Another mechanism (by index): a turn turns with its pose (×
    /// ratio_pm), a slide moves only while it turns.
    Mech(usize),
}

/// (Hazards, slice 4) A `mech` line.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MechDef {
    pub name: String,
    pub kind: MechKind,
    pub parts: Vec<String>,
    /// mm: what it turns about or hangs from.
    pub pivot: [i32; 3],
    /// 0 x, 1 y, 2 z.
    pub axis: usize,
    pub lo: i32,
    pub hi: i32,
    pub start: i32,
    pub driver: Driver,
    pub ratio_pm: i32,
}

/// (Hazards, slice 4) What E does at a thing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Sluice,
    Lift,
    Drop,
    Wind,
    Door,
    Push,
    /// (The ladder, slice 2) the bell by your gate: the next bout.
    Bell,
    /// (The ladder, slice 3) the terminal in your half: the page opens its
    /// panel; points are spent by a `spend` line.
    Terminal,
    /// (The gun range, slice 2) the ammo crate by the rack: full
    /// magazines in the chest rig for the gun in hand (`gun::restock`).
    Ammo,
}

/// (Hazards, slice 4) A `use` line: the thing (a mechanism's name, or a
/// part's), what E does there and to which mechanism.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UseDef {
    pub thing: String,
    pub action: Action,
    pub target: usize,
}

/// (Hazards, slice 4) A `hold` line: a part holding a mechanism up.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HoldDef {
    pub mech: usize,
    pub part: String,
}

/// (Hazards, slice 4) A `plate` line: a part a body's weight trips, and
/// the mechanisms it trips.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlateDef {
    pub part: String,
    pub targets: Vec<usize>,
}

/// One block: x0 y0 z0 x1 y1 z1 (mm) and its material.
pub type Block = [i32; 7];

/// The plan built.
pub struct Built {
    pub plan: Plan,
    pub blocks: Vec<Block>,
    pub ground_count: usize,
    pub digest: u32,
    /// Each part block's box (a part's, or a stair's step), after the ground's.
    owner: Vec<[i32; 6]>,
    cols: Cols,
    /// The ground: heights by cell (None where a part stands in it).
    pub heights: Vec<Option<i32>>,
    /// The ground: each cell's block number (None where a part stands in it).
    ground_ids: Vec<Option<u32>>,
    gw: i32,
    gd: i32,
    /// (Hazards, slice 3) the blocks of the plan's `lit` parts, burning
    /// from the start and never used up.
    pub lit: Vec<u32>,
    /// (Hazards, slice 4) each block's mechanism (None: it does not move);
    /// each mechanism's blocks; each `use`'s, `hold`'s and `plate`'s.
    pub mech_of: Vec<Option<u16>>,
    pub mech_blocks: Vec<Vec<u32>>,
    pub use_blocks: Vec<Vec<u32>>,
    pub hold_blocks: Vec<Vec<u32>>,
    pub plate_blocks: Vec<Vec<u32>>,
}

struct Cols {
    x0: i32,
    z0: i32,
    w: i32,
    d: i32,
    start: Vec<u32>,
    ids: Vec<u32>,
}

fn floor_div(a: i64, b: i64) -> i64 {
    a.div_euclid(b)
}

/// Whether `p` is in block `b`: x and z from its low face up to (not on)
/// its high one, y strictly between its bottom and top.
fn within(b: &Block, p: [i32; 3]) -> bool {
    p[0] >= b[0] && p[0] < b[3] && p[2] >= b[2] && p[2] < b[5] && p[1] > b[1] && p[1] < b[4]
}

/// The plan's hash: the same as place.js's.
pub fn hash(i: i32, j: i32, seed: i32) -> u32 {
    let mut h = seed as u32;
    h ^= (i as u32).wrapping_mul(0x9e37_79b1);
    h = (h ^ (h >> 16)).wrapping_mul(0x85eb_ca6b);
    h ^= (j as u32).wrapping_mul(0xc2b2_ae35);
    h = (h ^ (h >> 13)).wrapping_mul(0x27d4_eb2f);
    h ^= h >> 16;
    h
}

/// Value noise of ±`amp` on a `lattice` grid from (x0, z0), at (x, z), mm.
pub fn noise(x: i32, z: i32, x0: i32, z0: i32, lattice: i32, amp: i32, seed: i32) -> i32 {
    let l = i64::from(lattice);
    let (gx, gz) = (floor_div(i64::from(x - x0), l), floor_div(i64::from(z - z0), l));
    let (rx, rz) = (i64::from(x - x0) - gx * l, i64::from(z - z0) - gz * l);
    let span = 2 * u32::try_from(amp).unwrap_or(0) + 1;
    let v = |i: i64, j: i64| i64::from(hash(i as i32, j as i32, seed) % span) - i64::from(amp);
    let num = v(gx, gz) * (l - rx) * (l - rz) + v(gx + 1, gz) * rx * (l - rz) + v(gx, gz + 1) * (l - rx) * rz + v(gx + 1, gz + 1) * rx * rz;
    floor_div(num, l * l) as i32
}

/// [lo, hi) cut into blocks of `size` from lo; `shift`: the first is half.
fn tile(lo: i32, hi: i32, size: i32, shift: bool) -> Vec<(i32, i32)> {
    let mut out = Vec::new();
    let mut p = lo;
    let mut next = lo + if shift { size / 2 } else { size };
    while p < hi {
        let q = next.min(hi);
        if q > p {
            out.push((p, q));
        }
        p = q;
        next = p + size;
    }
    out
}

/// Read a plan (see the file's header).
pub fn parse(text: &str) -> Result<Plan, String> {
    let mut plan = Plan::default();
    // (hazards, slice 3) each room's `up`, named, found when all are read
    let mut ups: Vec<String> = Vec::new();
    // (hazards, slice 4) names found when all are read
    let mut mech_drivers: Vec<String> = Vec::new();
    let mut use_targets: Vec<String> = Vec::new();
    let mut hold_mechs: Vec<String> = Vec::new();
    let mut plate_targets: Vec<Vec<String>> = Vec::new();
    let mut have = (false, false);
    for (n, raw) in text.lines().enumerate() {
        let line = raw.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let w: Vec<&str> = line.split_whitespace().collect();
        let bad = |why: &str| format!("place line {}: {why}", n + 1);
        let ints = |from: usize, k: usize| -> Result<Vec<i32>, String> {
            let out: Vec<i32> = w.iter().skip(from).take(k).filter_map(|v| v.parse().ok()).collect();
            if out.len() == k { Ok(out) } else { Err(bad(&format!("{} wants {k} integers from word {}", w[0], from + 1))) }
        };
        let materials = &plan.materials;
        let mat = |name: &str| -> Result<u8, String> {
            materials.iter().position(|m| m.name == name).map(|i| i as u8).ok_or_else(|| bad(&format!("no material {name}")))
        };
        match w[0] {
            "plan" => plan.version = ints(1, 1)?[0],
            "field" => {
                plan.field = ints(1, 6)?.try_into().unwrap();
                have.0 = true;
            }
            "material" => {
                if w.len() != 9 {
                    return Err(bad("material <name> <class> <pattern> <r> <g> <b> <vary> <density>"));
                }
                if !["earth", "stone", "timber"].contains(&w[2]) {
                    return Err(bad(&format!("class {}", w[2])));
                }
                let v = ints(4, 5)?;
                plan.materials.push(Material {
                    name: w[1].into(),
                    class: w[2].into(),
                    pattern: w[3].into(),
                    rgb: [v[0], v[1], v[2]],
                    vary: v[3],
                    density: v[4],
                });
            }
            "ground" => {
                if w.len() != 10 {
                    return Err(bad("ground <cell> <bottom> <lattice> <amp> <seed> <material> <material2> <patch> <share2>"));
                }
                let v = ints(1, 5)?;
                let p = ints(8, 2)?;
                plan.ground = Some(Ground {
                    cell: v[0],
                    bottom: v[1],
                    lattice: v[2],
                    amp: v[3],
                    seed: v[4],
                    material: mat(w[6])?,
                    material2: mat(w[7])?,
                    patch: p[0],
                    share2: p[1],
                });
                have.1 = true;
            }
            // (the yard, worn) paint only: the client draws it, the server has no use for it
            "wear" => {
                ints(1, 4)?;
            }
            // (the town, worn) indoors, where the page draws no weather
            "dry" => {
                ints(1, 6)?;
            }
            "flat" => plan.flats.push(ints(1, 6)?.try_into().unwrap()),
            "dip" => plan.dips.push(ints(1, 6)?.try_into().unwrap()),
            "box" => {
                if w.len() != 14 {
                    return Err(bad("box <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <bx> <by> <bz> <bond> <cut>"));
                }
                let v = ints(3, 11)?;
                if !(v[3] > v[0] && v[4] > v[1] && v[5] > v[2] && v[6] > 0 && v[7] > 0 && v[8] > 0) {
                    return Err(bad("an empty box or block"));
                }
                plan.parts.push(Part {
                    name: w[1].into(),
                    material: mat(w[2])?,
                    b: [v[0], v[1], v[2], v[3], v[4], v[5]],
                    block: [v[6], v[7], v[8]],
                    shape: Shape::Box { bond: v[9] },
                    cut: v[10] != 0,
                });
            }
            "stair" => {
                if w.len() != 16 {
                    return Err(bad("stair <name> <material> <x0> <y0> <z0> <x1> <z1> <dir> <steps> <rise> <thick> <bx> <by> <bz> <cut>"));
                }
                let v = ints(3, 5)?;
                let dir = match w[8] {
                    "px" => (0, 1),
                    "nx" => (0, -1),
                    "pz" => (2, 1),
                    "nz" => (2, -1),
                    d => return Err(bad(&format!("direction {d}"))),
                };
                let s = ints(9, 7)?;
                let span = if dir.0 == 0 { v[3] - v[0] } else { v[4] - v[2] };
                if !(s[0] > 0 && span % s[0] == 0 && s[1] > 0 && v[3] > v[0] && v[4] > v[2]) {
                    return Err(bad("the steps must divide the footprint"));
                }
                plan.parts.push(Part {
                    name: w[1].into(),
                    material: mat(w[2])?,
                    b: [v[0], v[1], v[2], v[3], v[1] + s[0] * s[1], v[4]],
                    block: [s[3], s[4], s[5]],
                    shape: Shape::Stair { dir, steps: s[0], rise: s[1], thick: s[2] },
                    cut: s[6] != 0,
                });
            }
            "grid" => {
                if w.len() != 14 {
                    return Err(bad("grid <name> <material> <x0> <y0> <z0> <x1> <y1> <z1> <px> <pz> <bx> <by> <bz>"));
                }
                let v = ints(3, 11)?;
                if !(v[3] > v[0] && v[4] > v[1] && v[5] > v[2] && v[6] > 0 && v[7] > 0 && v[8] > 0 && v[9] > 0 && v[10] > 0) {
                    return Err(bad("an empty grid, pitch or block"));
                }
                plan.parts.push(Part {
                    name: w[1].into(),
                    material: mat(w[2])?,
                    b: [v[0], v[1], v[2], v[3], v[4], v[5]],
                    block: [v[8], v[9], v[10]],
                    shape: Shape::Grid { pitch: (v[6], v[7]) },
                    cut: false,
                });
            }
            "basin" => {
                if w.len() != 9 {
                    return Err(bad("basin <name> <x0> <z0> <x1> <z1> <bottom> <level> <brim>"));
                }
                let v = ints(2, 7)?;
                if !(v[2] > v[0] && v[3] > v[1] && v[4] <= v[5] && v[5] <= v[6]) {
                    return Err(bad("a basin's footprint, and its bottom <= level <= brim"));
                }
                plan.basins.push(Basin { name: w[1].into(), at: [v[0], v[1], v[2], v[3]], bottom: v[4], level: v[5], brim: v[6], shut: v[5] });
            }
            // (hazards, slice 2) the level a basin goes to with the sluice shut
            "fill" => {
                if w.len() != 3 {
                    return Err(bad("fill <basin> <level>"));
                }
                let v = ints(2, 1)?;
                let Some(basin) = plan.basins.iter_mut().find(|b| b.name == w[1]) else {
                    return Err(bad(&format!("no basin {}", w[1])));
                };
                if !(basin.bottom <= v[0] && v[0] <= basin.brim) {
                    return Err(bad("a fill's level between its basin's bottom and brim"));
                }
                basin.shut = v[0];
            }
            // (weather, slice 1) a drainage grate in the floor: not a
            // block (the digest does not see it); the grid's liquid that
            // reaches it is gone, and the page draws it as iron bars
            "grate" => {
                if w.len() != 6 {
                    return Err(bad("grate <name> <x0> <z0> <x1> <z1>"));
                }
                let v = ints(2, 4)?;
                if !(v[2] > v[0] && v[3] > v[1]) {
                    return Err(bad("a grate's footprint"));
                }
                plan.grates.push(Grate { name: w[1].into(), at: [v[0], v[1], v[2], v[3]] });
            }
            // (the yard's ladders) a volume a body climbs: not a block
            // (the digest does not see it)
            "climb" => {
                if w.len() != 8 {
                    return Err(bad("climb <name> <x0> <y0> <z0> <x1> <y1> <z1>"));
                }
                let v = ints(2, 6)?;
                if !(v[3] > v[0] && v[4] > v[1] && v[5] > v[2]) {
                    return Err(bad("a climb's box"));
                }
                plan.climbs.push(Climb { name: w[1].into(), at: [v[0], v[1], v[2], v[3], v[4], v[5]] });
            }
            // (weather fix-ups, fix 9) where the rain falling in a
            // footprint runs to: not a block (the digest does not see it);
            // the grid's hollows in it give their rain at its point
            "catch" => {
                if w.len() != 8 {
                    return Err(bad("catch <name> <x0> <z0> <x1> <z1> <x> <z>"));
                }
                let v = ints(2, 6)?;
                if !(v[2] > v[0] && v[3] > v[1] && v[4] >= v[0] && v[4] < v[2] && v[5] >= v[1] && v[5] < v[3]) {
                    return Err(bad("a catch's footprint, its point inside it"));
                }
                plan.catches.push(Catch { name: w[1].into(), at: [v[0], v[1], v[2], v[3]], to: [v[4], v[5]] });
            }
            "flow" => {
                if w.len() != 9 {
                    return Err(bad("flow <name> <x0> <z0> <x1> <z1> <dx> <dz> <speed_mm_s>"));
                }
                let v = ints(2, 7)?;
                if !(v[2] > v[0] && v[3] > v[1] && v[6] >= 0) {
                    return Err(bad("a flow's footprint, and its speed 0 or more"));
                }
                plan.flows.push(Flow { name: w[1].into(), at: [v[0], v[1], v[2], v[3]], dir: [v[4], v[5]], speed_mm_s: v[6] });
            }
            "anchor" => plan.anchors.push((w.get(1).copied().unwrap_or("").into(), ints(2, 4)?.try_into().unwrap())),
            "matter" => {
                if w.len() != 8 {
                    return Err(bad("matter <material> <edge> <blow> <point> <wear_pm> <most> <bite_mm_s>"));
                }
                let m = usize::from(mat(w[1])?);
                let v = ints(2, 6)?;
                if v.iter().any(|&x| x < 0) || v[4] > i32::from(crate::schema::BlockState::GONE) {
                    return Err(bad("a matter row's numbers are 0 or more, its most at most 4"));
                }
                plan.matter.resize(plan.matter.len().max(m + 1), None);
                plan.matter[m] = Some(Matter { edge: v[0], blow: v[1], point: v[2], wear_pm: v[3], most: v[4] as u8, bite_mm_s: v[5] });
            }
            // (hazards, slice 3) fire: how a material burns, the rooms
            // that hold smoke, the parts burning from the start
            "burn" => {
                if w.len() != 7 {
                    return Err(bad("burn <material> <catch> <heat> <burn_ms> <leaves> <smoke>"));
                }
                let m = usize::from(mat(w[1])?);
                let v = ints(2, 5)?;
                if v.iter().any(|&x| x < 0) || v[0] == 0 || v[3] >= i32::from(crate::schema::BlockState::GONE) {
                    return Err(bad("a burn row's numbers are 0 or more, its catch more than 0, its leaves under 4"));
                }
                plan.burn.resize(plan.burn.len().max(m + 1), None);
                plan.burn[m] = Some(Burn { catch: v[0], heat: v[1], burn_ms: v[2], leaves: v[3] as u8, smoke: v[4] });
            }
            "room" => {
                if w.len() != 10 {
                    return Err(bad("room <name> <x0> <y0> <z0> <x1> <y1> <z1> <vent_pm> <up>"));
                }
                let v = ints(2, 7)?;
                if !(v[3] > v[0] && v[4] > v[1] && v[5] > v[2] && (0..=1000).contains(&v[6])) {
                    return Err(bad("a room's box, and its vent 0..1000"));
                }
                ups.push(w[9].to_string());
                plan.rooms.push(Room { name: w[1].into(), b: [v[0], v[1], v[2], v[3], v[4], v[5]], vent_pm: v[6], up: None });
            }
            "lit" => {
                if w.len() != 2 {
                    return Err(bad("lit <part>"));
                }
                plan.lit.push(w[1].into());
            }
            // (the yard's weeds) a material drawn but not in the way
            "soft" => {
                if w.len() != 2 {
                    return Err(bad("soft <material>"));
                }
                plan.soft.push(mat(w[1])?);
            }
            // (hazards, slice 4) the mechanisms; their names (drivers,
            // targets) are found when all are read
            "mech" => {
                if w.len() != 13 {
                    return Err(bad("mech <name> <kind> <parts> <px> <py> <pz> <axis> <lo> <hi> <start> <driver> <ratio_pm>"));
                }
                let kind = match w[2] {
                    "turn" => MechKind::Turn,
                    "slide" => MechKind::Slide,
                    "hinge" => MechKind::Hinge,
                    "swing" => MechKind::Swing,
                    k => return Err(bad(&format!("kind {k}"))),
                };
                let axis = ["x", "y", "z"].iter().position(|a| *a == w[7]).ok_or_else(|| bad(&format!("axis {}", w[7])))?;
                let p = ints(4, 3)?;
                let v = ints(8, 3)?;
                let ratio = ints(12, 1)?[0];
                if v[0] > v[1] && kind != MechKind::Hinge {
                    return Err(bad("a mech's lo at most its hi"));
                }
                mech_drivers.push(w[11].to_string());
                plan.mechs.push(MechDef {
                    name: w[1].into(),
                    kind,
                    parts: w[3].split(',').map(String::from).collect(),
                    pivot: [p[0], p[1], p[2]],
                    axis,
                    lo: v[0],
                    hi: v[1],
                    start: v[2],
                    driver: Driver::Own,
                    ratio_pm: ratio,
                });
            }
            "use" => {
                if w.len() != 4 {
                    return Err(bad("use <thing> <action> <target>"));
                }
                let action = match w[2] {
                    "sluice" => Action::Sluice,
                    "lift" => Action::Lift,
                    "drop" => Action::Drop,
                    "wind" => Action::Wind,
                    "door" => Action::Door,
                    "push" => Action::Push,
                    "bell" => Action::Bell,
                    "terminal" => Action::Terminal,
                    "ammo" => Action::Ammo,
                    a => return Err(bad(&format!("action {a}"))),
                };
                use_targets.push(w[3].to_string());
                plan.uses.push(UseDef { thing: w[1].into(), action, target: 0 });
            }
            "hold" => {
                if w.len() != 3 {
                    return Err(bad("hold <mechanism> <part>"));
                }
                hold_mechs.push(w[1].to_string());
                plan.holds.push(HoldDef { mech: 0, part: w[2].into() });
            }
            "plate" => {
                if w.len() != 3 {
                    return Err(bad("plate <part> <targets>"));
                }
                plate_targets.push(w[2].split(',').map(String::from).collect());
                plan.plates.push(PlateDef { part: w[1].into(), targets: Vec::new() });
            }
            other => return Err(bad(&format!("unknown line {other}"))),
        }
    }
    if !(have.0 && have.1) || plan.materials.is_empty() {
        return Err("a plan needs plan, field, material and ground lines".into());
    }
    for (i, up) in ups.iter().enumerate() {
        if up != "-" {
            let to = plan.rooms.iter().position(|r| r.name == *up).ok_or_else(|| format!("room {}: no room {up}", plan.rooms[i].name))?;
            plan.rooms[i].up = Some(to);
        }
    }
    let mech_index = |plan: &Plan, name: &str| plan.mechs.iter().position(|m| m.name == name).ok_or_else(|| format!("no mechanism {name}"));
    for (i, d) in mech_drivers.iter().enumerate() {
        plan.mechs[i].driver = match d.as_str() {
            "-" => Driver::Own,
            "water" => Driver::Water,
            name => Driver::Mech(mech_index(&plan, name)?),
        };
    }
    for (i, t) in use_targets.iter().enumerate() {
        plan.uses[i].target = mech_index(&plan, t)?;
    }
    for (i, m) in hold_mechs.iter().enumerate() {
        plan.holds[i].mech = mech_index(&plan, m)?;
    }
    for (i, ts) in plate_targets.iter().enumerate() {
        plan.plates[i].targets = ts.iter().map(|t| mech_index(&plan, t)).collect::<Result<_, _>>()?;
    }
    Ok(plan)
}

/// A part's boxes: a box itself, a stair's steps.
pub fn boxes_of(part: &Part) -> Vec<[i32; 6]> {
    let [x0, y0, z0, x1, _, z1] = part.b;
    match part.shape {
        Shape::Box { .. } => vec![part.b],
        Shape::Stair { dir: (axis, sign), steps, rise, thick } => {
            let (lo, hi) = if axis == 0 { (x0, x1) } else { (z0, z1) };
            let len = (hi - lo) / steps;
            (0..steps)
                .map(|i| {
                    let a = if sign > 0 { lo + i * len } else { hi - (i + 1) * len };
                    let top = y0 + rise * (i + 1);
                    let bottom = if thick > 0 { y0.max(top - thick) } else { y0 };
                    if axis == 0 { [a, bottom, z0, a + len, top, z1] } else { [x0, bottom, a, x1, top, a + len] }
                })
                .collect()
        }
        Shape::Grid { pitch: (px, pz) } => {
            let (y0, y1) = (part.b[1], part.b[4]);
            let [bx, _, bz] = part.block;
            let mut out = Vec::new();
            let mut za = z0;
            while za < z1 {
                let mut xa = x0;
                while xa < x1 {
                    out.push([xa, y0, za, (xa + bx).min(x1), y1, (za + bz).min(z1)]);
                    xa += px;
                }
                za += pz;
            }
            out
        }
    }
}

/// (Hazards, slice 4) Whether hinge `d` at `pose` (mrad) is open: past
/// half way from its lo (no longer in the way; the page's `hingeOpen`).
pub fn hinge_open(d: &MechDef, pose: f64) -> bool {
    (pose - f64::from(d.lo)).abs() * 2.0 > f64::from((d.hi - d.lo).abs())
}

/// How many blocks a part is tiled into (as [`build`] tiles it).
fn block_count(part: &Part) -> u32 {
    let [bx, by, bz] = part.block;
    let bond = match part.shape {
        Shape::Box { bond } => bond,
        _ => 0,
    };
    let mut n = 0u32;
    for [x0, y0, z0, x1, y1, z1] in boxes_of(part) {
        let long_x = x1 - x0 >= z1 - z0;
        for (k, _) in tile(y0, y1, by, false).into_iter().enumerate() {
            let shift_course = bond == 1 && k % 2 == 1;
            for (jz, _) in tile(z0, z1, bz, shift_course && !long_x).into_iter().enumerate() {
                let shift_x = (shift_course && long_x) || (bond == 2 && jz % 2 == 1);
                n += tile(x0, x1, bx, shift_x).len() as u32;
            }
        }
    }
    n
}

/// Build a plan's blocks (the same blocks, in the same order, as
/// place.js's `build`).
pub fn build(plan: Plan) -> Result<Built, String> {
    let [fx0, _, fz0, fx1, _, fz1] = plan.field;
    let g = plan.ground.clone().ok_or("no ground")?;
    let cell = g.cell;
    if (fx1 - fx0) % cell != 0 || (fz1 - fz0) % cell != 0 {
        return Err("the field must be whole ground cells".into());
    }
    let (gw, gd) = ((fx1 - fx0) / cell, (fz1 - fz0) / cell);
    let cuts: Vec<[i32; 6]> = plan.parts.iter().filter(|p| p.cut).map(|p| p.b).collect();
    let mut blocks: Vec<Block> = Vec::new();
    let mut heights = vec![None; (gw * gd) as usize];
    let mut ground_ids = vec![None; (gw * gd) as usize];
    for j in 0..gd {
        for i in 0..gw {
            let (cx, cz) = (fx0 + i * cell + cell / 2, fz0 + j * cell + cell / 2);
            if cuts.iter().any(|b| cx >= b[0] && cx < b[3] && cz >= b[2] && cz < b[5]) {
                continue;
            }
            let mut h = i64::from(noise(cx, cz, fx0, fz0, g.lattice, g.amp, g.seed));
            let dist = |f: &[i32; 6]| -> i64 {
                let dx = (f[0] - cx).max(0).max(cx - f[2]);
                let dz = (f[1] - cz).max(0).max(cz - f[3]);
                i64::from(dx.max(dz))
            };
            for f in &plan.flats {
                let (y, blend) = (i64::from(f[4]), i64::from(f[5]));
                let t = dist(f).min(blend);
                h = floor_div(y * (blend - t) + h * t, blend);
            }
            for f in &plan.dips {
                let (depth, blend) = (i64::from(f[4]), i64::from(f[5]));
                let t = dist(f).min(blend);
                h -= floor_div(depth * (blend - t), blend);
            }
            let h = (floor_div(h, i64::from(Q)) * i64::from(Q)) as i32;
            let patch = noise(cx, cz, fx0, fz0, g.patch, 1000, g.seed + 1) + 1000 < 2 * g.share2;
            heights[(j * gw + i) as usize] = Some(h);
            ground_ids[(j * gw + i) as usize] = Some(blocks.len() as u32);
            let m = if patch { g.material2 } else { g.material };
            blocks.push([cx - cell / 2, g.bottom, cz - cell / 2, cx + cell / 2, h, cz + cell / 2, i32::from(m)]);
        }
    }
    let ground_count = blocks.len();
    let mut owner = Vec::new();
    let mut lit = Vec::new();
    for part in &plan.parts {
        let [bx, by, bz] = part.block;
        let lit_part = plan.lit.iter().any(|n| *n == part.name);
        for [x0, y0, z0, x1, y1, z1] in boxes_of(part) {
            let long_x = x1 - x0 >= z1 - z0;
            let bond = match part.shape {
                Shape::Box { bond } => bond,
                Shape::Stair { .. } | Shape::Grid { .. } => 0,
            };
            for (k, (ya, yb)) in tile(y0, y1, by, false).into_iter().enumerate() {
                let shift_course = bond == 1 && k % 2 == 1;
                for (jz, (za, zb)) in tile(z0, z1, bz, shift_course && !long_x).into_iter().enumerate() {
                    let shift_x = (shift_course && long_x) || (bond == 2 && jz % 2 == 1);
                    for (xa, xb) in tile(x0, x1, bx, shift_x) {
                        if lit_part {
                            lit.push(blocks.len() as u32);
                        }
                        blocks.push([xa, ya, za, xb, yb, zb, i32::from(part.material)]);
                        owner.push([x0, y0, z0, x1, y1, z1]);
                    }
                }
            }
        }
    }
    let mut digest: u32 = 2_166_136_261;
    for b in &blocks {
        for v in b {
            digest = (digest ^ (*v as u32)).wrapping_mul(16_777_619);
        }
    }
    // the parts' blocks by 1 m column
    let parts = &blocks[ground_count..];
    let x0 = parts.iter().map(|b| b[0]).min().unwrap_or(fx0).min(fx0);
    let z0 = parts.iter().map(|b| b[2]).min().unwrap_or(fz0).min(fz0);
    let x1 = parts.iter().map(|b| b[3]).max().unwrap_or(fx1).max(fx1);
    let z1 = parts.iter().map(|b| b[5]).max().unwrap_or(fz1).max(fz1);
    let (cx0, cz0) = (x0.div_euclid(COL), z0.div_euclid(COL));
    let (cw, cd) = ((x1 - 1).div_euclid(COL) - cx0 + 1, (z1 - 1).div_euclid(COL) - cz0 + 1);
    let mut lists: Vec<Vec<u32>> = vec![Vec::new(); (cw * cd) as usize];
    for (k, b) in parts.iter().enumerate() {
        if plan.soft.contains(&(b[6] as u8)) {
            continue;
        }
        for c in b[2].div_euclid(COL) - cz0..=(b[5] - 1).div_euclid(COL) - cz0 {
            for a in b[0].div_euclid(COL) - cx0..=(b[3] - 1).div_euclid(COL) - cx0 {
                lists[(c * cw + a) as usize].push((ground_count + k) as u32);
            }
        }
    }
    let mut start = vec![0u32];
    let mut ids = Vec::new();
    for l in lists {
        ids.extend(l);
        start.push(ids.len() as u32);
    }
    let mut plan = plan;
    plan.matter.resize(plan.materials.len(), None);
    plan.burn.resize(plan.materials.len(), None);
    if let Some(n) = plan.lit.iter().find(|n| !plan.parts.iter().any(|p| p.name == **n)) {
        return Err(format!("lit: no part {n}"));
    }
    // (hazards, slice 4) each part's blocks, by name, for the mechanisms
    let mut by_part: std::collections::HashMap<&str, Vec<u32>> = std::collections::HashMap::new();
    {
        let mut id = ground_count as u32;
        for part in &plan.parts {
            let n = block_count(part);
            by_part.entry(part.name.as_str()).or_default().extend(id..id + n);
            id += n;
        }
        if id as usize != blocks.len() {
            return Err("the parts' blocks were miscounted".into());
        }
    }
    let part_blocks = |name: &str| by_part.get(name).cloned().ok_or_else(|| format!("no part {name}"));
    let mut mech_of: Vec<Option<u16>> = vec![None; blocks.len()];
    let mut mech_blocks = Vec::new();
    for (i, m) in plan.mechs.iter().enumerate() {
        let mut ids = Vec::new();
        for p in &m.parts {
            ids.extend(part_blocks(p).map_err(|e| format!("mech {}: {e}", m.name))?);
        }
        for &id in &ids {
            if mech_of[id as usize].is_some() {
                return Err(format!("mech {}: a block is in two mechanisms", m.name));
            }
            mech_of[id as usize] = Some(i as u16);
        }
        mech_blocks.push(ids);
    }
    let thing = |name: &str| -> Result<Vec<u32>, String> {
        match plan.mechs.iter().position(|m| m.name == name) {
            Some(i) => Ok(mech_blocks[i].clone()),
            None => part_blocks(name),
        }
    };
    let use_blocks = plan.uses.iter().map(|u| thing(&u.thing).map_err(|e| format!("use {}: {e}", u.thing))).collect::<Result<Vec<_>, _>>()?;
    let hold_blocks = plan.holds.iter().map(|h| part_blocks(&h.part).map_err(|e| format!("hold: {e}"))).collect::<Result<Vec<_>, _>>()?;
    let plate_blocks = plan.plates.iter().map(|p| part_blocks(&p.part).map_err(|e| format!("plate: {e}"))).collect::<Result<Vec<_>, _>>()?;
    drop(by_part);
    Ok(Built {
        plan,
        blocks,
        ground_count,
        digest,
        owner,
        cols: Cols { x0: cx0, z0: cz0, w: cw, d: cd, start, ids },
        heights,
        ground_ids,
        gw,
        gd,
        lit,
        mech_of,
        mech_blocks,
        use_blocks,
        hold_blocks,
        plate_blocks,
    })
}

/// The arena's plan, built once.
/// (Deathmatch, slice 3: each place's own, for the thread's place.)
pub fn get() -> &'static Built {
    static BUILT: [OnceLock<Built>; PLACES.len()] = [const { OnceLock::new() }; PLACES.len()];
    let i = current();
    BUILT[i].get_or_init(|| {
        let (text, file) = plan_of(i);
        parse(text).and_then(build).unwrap_or_else(|e| panic!("{file}: {e}"))
    })
}

/// The `place` frame: the plan's version, its blocks' count and digest,
/// then the plan's text as written (the page builds it), then `changes`
/// and one `<block> <level> <drop_mm>` line per changed block (slices
/// 4-5, `matter`).
///
/// (Cached plans) The plan's text is no longer in the frame: a `from
/// <path>` line names the file the page fetches it from ([`plan_file`]),
/// keyed by the text's hash, so a browser downloads each version once.
pub fn frame(changes: &[(u32, crate::schema::BlockState)]) -> String {
    let b = get();
    let mut out = format!("place\n{} {} {}\n", b.plan.version, b.blocks.len(), b.digest);
    out.push_str(&format!("from {}\n", plan_path(current())));
    out.push_str("changes\n");
    out.push_str(&changes_lines(changes));
    out
}

/// (Cached plans) A `place` frame with its `from <path>` line put back as
/// the plan's text, for a reader with no fetch (the native bots' host);
/// any other frame, or a path not this server's, as it is.
pub fn frame_with_plan(frame: &str) -> std::borrow::Cow<'_, str> {
    let Some(rest) = frame.strip_prefix("place\n") else { return frame.into() };
    let Some((head, body)) = rest.split_once('\n') else { return frame.into() };
    let Some((from, tail)) = body.split_once('\n') else { return frame.into() };
    let Some(path) = from.strip_prefix("from ") else { return frame.into() };
    match (0..PLACES.len()).find(|i| plan_path(*i) == path) {
        Some(i) => {
            let plan = plan_of(i).0;
            format!("place\n{head}\n{plan}{}{tail}", if plan.ends_with('\n') { "" } else { "\n" }).into()
        }
        None => frame.into(),
    }
}

/// (Cached plans) The hash of place `i`'s plan text, worked out once.
fn plan_hash(i: usize) -> u64 {
    static HASH: [OnceLock<u64>; PLACES.len()] = [const { OnceLock::new() }; PLACES.len()];
    *HASH[i].get_or_init(|| kit::http::fnv(plan_of(i).0.as_bytes()))
}

/// (Cached plans) The path of place `i`'s plan file: `/place/<name>.txt`,
/// with its text's hash, `?h=<16 hex>`, so a new version is a new URL.
pub fn plan_path(i: usize) -> String {
    format!("/place/{}.txt?h={:016x}", PLACES[i], plan_hash(i))
}

/// (Cached plans) `GET /place/<name>.txt?h=<hash>`: the plan's text,
/// cached by the browser for good (its URL changes with it), or `None`
/// for another path. A hash that is not the text's now (a page from
/// before a deploy) is a 404: the page reconnects and is sent the new one.
pub fn plan_file(path: &str, h: Option<&str>) -> Option<kit::http::Response> {
    let name = path.strip_prefix("/place/")?.strip_suffix(".txt")?;
    let Some(i) = index_of(name) else { return Some(kit::http::Response::not_found()) };
    let hash = format!("{:016x}", plan_hash(i));
    if h != Some(hash.as_str()) {
        return Some(kit::http::Response::not_found());
    }
    let mut res = kit::http::Response::text(plan_of(i).0.to_string());
    res.headers.push(("Cache-Control", "public, max-age=31536000, immutable".into()));
    res.headers.push(("ETag", format!("\"{hash}\"")));
    Some(res)
}

/// One `<block> <level> <drop_mm>` line per changed block: the `place`
/// frame's tail and the `blocks` frame's body.
pub fn changes_lines(changes: &[(u32, crate::schema::BlockState)]) -> String {
    let mut out = String::new();
    for (block, s) in changes {
        out.push_str(&format!("{block} {} {}\n", s.level, s.drop_mm));
    }
    out
}

impl Built {
    /// Calls `f` with the number of each block whose footprint may meet
    /// the box [x0, x1] × [z0, z1] (mm): the ground's columns there, then
    /// the parts' blocks in those index columns (a block in several is
    /// seen once per column: `f` must not mind). Where a block lies after
    /// a fall does not move it from its column (a fall is straight down).
    pub fn near_ids(&self, x0: i32, z0: i32, x1: i32, z1: i32, mut f: impl FnMut(u32)) {
        let [fx0, _, fz0, ..] = self.plan.field;
        let cell = self.plan.ground.as_ref().map_or(250, |g| g.cell);
        let (i0, i1) = (((x0 - fx0).div_euclid(cell)).max(0), ((x1 - fx0).div_euclid(cell)).min(self.gw - 1));
        let (j0, j1) = (((z0 - fz0).div_euclid(cell)).max(0), ((z1 - fz0).div_euclid(cell)).min(self.gd - 1));
        for j in j0..=j1 {
            for i in i0..=i1 {
                if let Some(id) = self.ground_ids[(j * self.gw + i) as usize] {
                    f(id);
                }
            }
        }
        let c = &self.cols;
        let (a0, a1) = ((x0.div_euclid(COL) - c.x0).max(0), (x1.div_euclid(COL) - c.x0).min(c.w - 1));
        let (b0, b1) = ((z0.div_euclid(COL) - c.z0).max(0), (z1.div_euclid(COL) - c.z0).min(c.d - 1));
        for b in b0..=b1 {
            for a in a0..=a1 {
                let k = (b * c.w + a) as usize;
                for &id in &c.ids[c.start[k] as usize..c.start[k + 1] as usize] {
                    f(id);
                }
            }
        }
    }

    /// (Hazards, slice 4) Whether block `id` is part of a mechanism that
    /// leaves where it was built (a slide, a hinge, a swing; a turning
    /// part keeps to the round it was built in).
    pub fn mobile(&self, id: u32) -> bool {
        self.mech_of.get(id as usize).copied().flatten().is_some_and(|m| self.plan.mechs[usize::from(m)].kind != MechKind::Turn)
    }

    /// Block `id`'s box as the plan built it (mm) and its material.
    pub fn block(&self, id: u32) -> Option<Block> {
        self.blocks.get(id as usize).copied()
    }

    /// (Hazards, slice 3) Material `m`'s `burn` row, if it burns.
    pub fn burn(&self, m: i32) -> Option<Burn> {
        usize::try_from(m).ok().and_then(|i| self.plan.burn.get(i).copied().flatten())
    }

    /// (Hazards, slice 3) The room whose box holds `p` (mm), if any.
    pub fn room_at(&self, p: [i32; 3]) -> Option<usize> {
        self.plan.rooms.iter().position(|r| (0..3).all(|k| p[k] >= r.b[k] && p[k] < r.b[3 + k]))
    }

    /// Material `m`'s `matter` row, if it has one.
    pub fn matter(&self, m: i32) -> Option<Matter> {
        usize::try_from(m).ok().and_then(|m| self.plan.matter.get(m).copied().flatten())
    }

    /// Calls `f` with each block whose footprint may hold (x, z) or meet
    /// the box [x0, x1] × [z0, z1] (mm): the ground's columns there, then
    /// the parts' blocks in those index columns (a block in several is
    /// seen once per column: `f` must not mind).
    fn near(&self, x0: i32, z0: i32, x1: i32, z1: i32, mut f: impl FnMut(&Block)) {
        self.near_owned(x0, z0, x1, z1, |b, _| f(b));
    }

    /// [`Built::near`], with each part block's part box (None: the ground).
    fn near_owned(&self, x0: i32, z0: i32, x1: i32, z1: i32, mut f: impl FnMut(&Block, Option<[i32; 6]>)) {
        let [fx0, _, fz0, ..] = self.plan.field;
        let cell = self.plan.ground.as_ref().map_or(250, |g| g.cell);
        let (i0, i1) = (((x0 - fx0).div_euclid(cell)).max(0), ((x1 - fx0).div_euclid(cell)).min(self.gw - 1));
        let (j0, j1) = (((z0 - fz0).div_euclid(cell)).max(0), ((z1 - fz0).div_euclid(cell)).min(self.gd - 1));
        let gb = self.plan.ground.as_ref().map_or(0, |g| g.bottom);
        let gm = self.plan.ground.as_ref().map_or(0, |g| i32::from(g.material));
        for j in j0..=j1 {
            for i in i0..=i1 {
                if let Some(h) = self.heights[(j * self.gw + i) as usize] {
                    let (cx, cz) = (fx0 + i * cell, fz0 + j * cell);
                    f(&[cx, gb, cz, cx + cell, h, cz + cell, gm], None);
                }
            }
        }
        let c = &self.cols;
        let (a0, a1) = ((x0.div_euclid(COL) - c.x0).max(0), (x1.div_euclid(COL) - c.x0).min(c.w - 1));
        let (b0, b1) = ((z0.div_euclid(COL) - c.z0).max(0), (z1.div_euclid(COL) - c.z0).min(c.d - 1));
        for b in b0..=b1 {
            for a in a0..=a1 {
                let k = (b * c.w + a) as usize;
                for &id in &c.ids[c.start[k] as usize..c.start[k + 1] as usize] {
                    // (hazards, slice 4: a part that leaves where it was
                    // built, a door, the lift, the portcullis, is not held to)
                    if self.mobile(id) {
                        continue;
                    }
                    f(&self.blocks[id as usize], Some(self.owner[id as usize - self.ground_count]));
                }
            }
        }
    }

    /// The highest top under (x, z) at or below `y` (mm); None over nothing.
    pub fn ground_at(&self, x: i32, z: i32, y: i32) -> Option<i32> {
        let mut best = None;
        self.near(x, z, x, z, |b| {
            if x >= b[0] && x < b[3] && z >= b[2] && z < b[5] && b[4] <= y && best.is_none_or(|t| b[4] > t) {
                best = Some(b[4]);
            }
        });
        best
    }

    /// (Rules as data, slice 2) The highest top at or below `y` under the
    /// level box (x0, z0)..(x1, z1) (mm), as a hull stands on it: any
    /// block the box overlaps. None over nothing.
    pub fn ground_under(&self, x0: i32, z0: i32, x1: i32, z1: i32, y: i32) -> Option<i32> {
        let mut best = None;
        self.near(x0, z0, x1, z1, |b| {
            if b[0] < x1 && b[3] > x0 && b[2] < z1 && b[5] > z0 && b[4] <= y && best.is_none_or(|t| b[4] > t) {
                best = Some(b[4]);
            }
        });
        best
    }

    /// The lowest top at (x, z) inside the field, if any block is there.
    /// (2026-12-21) not a Tower floor's ceiling: a body that fell through a
    /// hole in Shellshock's wheel with no ground under it was held up onto
    /// the ceiling's top, 100 m over the floor.
    pub fn lowest_top(&self, x: i32, z: i32) -> Option<i32> {
        let mut best: Option<i32> = None;
        let roof = self.plan.field[4];
        self.near(x, z, x, z, |b| {
            if x >= b[0] && x < b[3] && z >= b[2] && z < b[5] && b[4] <= roof && best.is_none_or(|t| b[4] < t) {
                best = Some(b[4]);
            }
        });
        best
    }

    /// Where a body set down at (x, z) from above stands (feet, mm): the
    /// highest top there with `clear` mm free over it (a body fits), the
    /// field's bottom over nothing. A respawn's place: not the cellar's
    /// floor under the keep's (the lowest top), and not inside a roof.
    /// (The Tower's world, 2026-12-18) only tops inside the field: the yard's
    /// Tower floor has its ceiling 96 m up, over the walkway, and a respawn
    /// was set down on it.
    pub fn standing_top(&self, x: i32, z: i32, clear: i32) -> i32 {
        let mut tops = Vec::new();
        let roof = self.plan.field[4];
        self.near(x, z, x, z, |b| {
            if x >= b[0] && x < b[3] && z >= b[2] && z < b[5] && b[4] <= roof {
                tops.push(b[4]);
            }
        });
        tops.sort_unstable_by(|a, b| b.cmp(a));
        tops.dedup();
        for t in tops {
            let y = self.surface_above(x, z, t);
            if y != t {
                continue;
            }
            if (1..=clear).step_by(100).chain([clear]).all(|d| !self.solid([x, y + d, z])) {
                return y;
            }
        }
        self.plan.field[1]
    }

    /// The top of the place under (x, z): the highest top there inside the
    /// field (not a Tower floor's ceiling); the field's bottom over nothing.
    pub fn top(&self, x: i32, z: i32) -> i32 {
        self.ground_at(x, z, self.plan.field[4]).unwrap_or(self.plan.field[1])
    }

    /// Whether `p` (mm) is inside a block (on its top or bottom is not).
    pub fn solid(&self, p: [i32; 3]) -> bool {
        let mut hit = false;
        self.near(p[0], p[2], p[0], p[2], |b| {
            hit |= within(b, p);
        });
        hit
    }

    /// The block `p` is inside with the highest top, if any, and its
    /// part's box (None: a ground column).
    fn inside(&self, p: [i32; 3]) -> Option<(Block, Option<[i32; 6]>)> {
        let mut best: Option<(Block, Option<[i32; 6]>)> = None;
        self.near_owned(p[0], p[2], p[0], p[2], |b, owner| {
            if within(b, p) && best.is_none_or(|(o, _)| b[4] > o[4]) {
                best = Some((*b, owner));
            }
        });
        best
    }

    /// The first surface at or above `y` at (x, z) with nothing just over
    /// it: `y` itself when it is clear.
    pub fn surface_above(&self, x: i32, z: i32, y: i32) -> i32 {
        let mut y = y;
        while let Some((k, _)) = self.inside([x, y + 1, z]) {
            y = k[4];
        }
        y
    }

    /// Whether `p` (mm) is inside the field (where bodies may be and
    /// things may fly), by `slack` mm.
    pub fn in_room(&self, p: [i32; 3], slack: i32) -> bool {
        let f = self.plan.field;
        (0..3).all(|k| p[k] >= f[k] - slack && p[k] <= f[3 + k] + slack)
    }

    /// A point (x, z) held inside the field, `margin` mm off its walls.
    pub fn clamp_xz(&self, x: i32, z: i32, margin: i32) -> (i32, i32) {
        let f = self.plan.field;
        (x.clamp(f[0] + margin, f[3] - margin), z.clamp(f[2] + margin, f[5] - margin))
    }

    /// (The yard's ladders) Whether a body with its feet at `p` (mm) is on a
    /// ladder: its hull meets a `climb` volume and its feet are in the
    /// volume's height (from just under its foot to its top).
    pub fn in_climb(&self, p: [i32; 3]) -> bool {
        self.plan.climbs.iter().any(|c| {
            let a = c.at;
            p[0] + HULL_MM > a[0] && p[0] - HULL_MM < a[3] && p[2] + HULL_MM > a[2] && p[2] - HULL_MM < a[5] && p[1] >= a[1] - 100 && p[1] <= a[4]
        })
    }

    /// A named place: x, y, z (mm) and yaw (mrad).
    pub fn anchor(&self, name: &str) -> Option<[i32; 4]> {
        self.plan.anchors.iter().find(|(n, _)| n == name).map(|(_, a)| *a)
    }
}

/// Body `pos` (feet, mm) held to what the place allows: inside the field
/// by the hull; its feet not in a block (a block's top up to `STEP_MM`
/// above them lifts them onto it; deeper they are moved out of its
/// nearest side, by the hull); not under the ground; and, when `rise_most`
/// is given (the most it may have risen since it was last seen, mm), not
/// higher than that above `was`: held under it, and then out of anything
/// that leaves it in (no walking up a cliff). A place the plan allows is
/// returned as it is.
pub fn hold(b: &Built, pos: [i32; 3], was: Option<[i32; 3]>, rise_most: i32) -> [i32; 3] {
    let (x, z) = b.clamp_xz(pos[0], pos[2], HULL_MM);
    let mut p = [x, pos[1], z];
    let most = was.map(|w| w[1].saturating_add(rise_most.max(0)));
    if let Some(m) = most {
        p[1] = p[1].min(m);
    }
    for _ in 0..4 {
        let Some((k, owner)) = b.inside([p[0], p[1] + 1, p[2]]) else { break };
        let surface = b.surface_above(p[0], p[2], p[1]);
        let reach = most.is_none_or(|m| surface <= m);
        if owner.is_none() || (surface - p[1] <= STEP_MM && reach) {
            p[1] = surface;
            continue;
        }
        // out of its part's nearest side, by the hull
        let o = owner.unwrap_or(k[..6].try_into().unwrap());
        let sides = [(p[0] - o[0], 0, -1), (o[3] - p[0], 0, 1), (p[2] - o[2], 2, -1), (o[5] - p[2], 2, 1)];
        let (_, axis, sign) = sides.into_iter().min_by_key(|s| s.0).unwrap();
        p[axis] = if sign < 0 { o[axis] - HULL_MM } else { o[3 + axis] + HULL_MM };
        let (x, z) = b.clamp_xz(p[0], p[2], HULL_MM);
        (p[0], p[2]) = (x, z);
    }
    match b.ground_at(p[0], p[2], p[1].saturating_add(1)) {
        Some(g) => p[1] = p[1].max(g),
        // under everything here: up onto its lowest surface
        None => {
            if let Some(low) = b.lowest_top(p[0], p[2]) {
                p[1] = b.surface_above(p[0], p[2], low);
            }
        }
    }
    p
}

/// What one connection last reported of each body's place (mm) and when
/// (ms): the rise a report may make is measured from it ([`hold`]).
#[derive(Default)]
pub struct Held {
    seen: std::collections::HashMap<crate::schema::BodyId, ([i32; 3], u64)>,
}

impl Held {
    /// `body` reported at `pos` at `now_ms`: where it is held (and kept,
    /// for the next report). `rise_mm` and `rise_mm_s` are the
    /// `place.rise_*` knobs (mm, mm/s).
    /// A place out past `pose::MAX_POS_MM` is not held: its message is
    /// refused as it was.
    pub fn body(&mut self, body: crate::schema::BodyId, pos: [i32; 3], now_ms: u64, rise_mm: i64, rise_mm_s: i64) -> [i32; 3] {
        if pos.iter().any(|&c| u64::from(c.unsigned_abs()) > crate::pose::MAX_POS_MM) {
            return pos;
        }
        let was = self.seen.get(&body).copied();
        let rise = was.map_or(0, |(_, t)| {
            let dt = i64::try_from(now_ms.saturating_sub(t)).unwrap_or(i64::MAX / 2_000_000);
            i32::try_from(rise_mm.saturating_add(rise_mm_s.saturating_mul(dt) / 1000)).unwrap_or(i32::MAX)
        });
        let p = hold(get(), pos, was.map(|(w, _)| w), rise);
        self.seen.insert(body, (p, now_ms));
        p
    }

    /// Where `body` was last held and when (mm, ms), if it has been seen.
    pub fn seen(&self, body: crate::schema::BodyId) -> Option<([i32; 3], u64)> {
        self.seen.get(&body).copied()
    }

    /// Forget `body` (a new clone, `R`): its next report is taken whole.
    pub fn forget(&mut self, body: Option<crate::schema::BodyId>) {
        match body {
            Some(b) => {
                self.seen.remove(&b);
            }
            None => self.seen.clear(),
        }
    }
}

/// Where something lying at (x, z), dropped from `y` (mm), comes to rest:
/// on the highest top there at or below `y` (the ground under a bridge it
/// fell past, not the bridge), inside the field.
pub fn rest_on(x: i32, z: i32, y: i32) -> (i32, i32, i32) {
    let b = get();
    let (x, z) = b.clamp_xz(x, z, 100);
    let g = b.ground_at(x, z, y).unwrap_or_else(|| b.lowest_top(x, z).unwrap_or(b.plan.field[1]));
    // (a top inside a solid mass, a course of the upper floor's: up to its surface)
    (x, b.surface_above(x, z, g), z)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ring_builds_with_its_marks_rack_and_stand() {
        let b = parse(RING).and_then(build).unwrap();
        for name in ["player", "clone", "rack", "stand"] {
            assert!(b.anchor(name).is_some(), "the ring has no `{name}` anchor");
        }
    }

    /// (Deathmatch, slice 1) The hall builds, with the duel's marks, rack
    /// and stand, its twelve spawns, and its levels where its header says.
    #[test]
    fn the_hall_builds_with_its_levels_and_spawns() {
        let b = parse(HALL).and_then(build).unwrap();
        for name in ["player", "clone", "rack", "stand", "great-rack"] {
            assert!(b.anchor(name).is_some(), "the hall has no `{name}` anchor");
        }
        assert_eq!((1..=99).map_while(|i| b.anchor(&format!("spawn-{i}"))).count(), 24);
        assert_eq!(b.top(3000, -5000), -400, "the court's middle");
        assert_eq!(b.ground_at(0, -5000, 1000), Some(-400), "under the bridge: the court");
        assert_eq!(b.top(-15000, -15000), -250, "the court's outer step");
        assert_eq!(b.top(0, -22000), 4000, "the south walkway");
        assert_eq!(b.top(0, -23850), 5000, "its parapet on the moat side");
        assert_eq!(b.standing_top(-22000, -9000, 2000), 4000, "the west walkway");
        assert_eq!(b.top(-5000, 0), 8000, "the bridge");
        assert_eq!(b.standing_top(150, -26850, 2000), -4000, "the moat's floor, between its spikes");
        assert_eq!(b.standing_top(0, -27000, 2000), -2200, "a moat spike's top (spikes that kill: 1.8 m)");
        // (2026-12-19) the floor round it, out to the Tower's wall (tools/hall-floor.py)
        println!("the hall: {} blocks, {} ground", b.blocks.len(), b.ground_count);
        assert!(b.anchor("tower-floor").is_some(), "the hall is a floor of the Tower");
        assert_eq!(b.ground_at(16000, -28000, 5000), Some(4000), "the south stone bridge over the moat");
        assert_eq!(b.ground_at(-16000, -28000, 5000), Some(4000), "the south plank");
        assert_eq!(b.ground_at(0, -40000, 2000), Some(0), "the outer floor");
        assert_eq!(b.ground_at(0, -50000, 2000), Some(0), "inside the south barrack");
        assert_eq!(b.ground_at(0, -50000, 9000), Some(8000), "its roof");
        assert_eq!(b.ground_at(77482, 15412, 3500), Some(3000), "an arch's sill in the Tower's wall");
        for i in 13..=24 {
            let a = b.anchor(&format!("spawn-{i}")).unwrap();
            assert_eq!(b.ground_at(a[0], a[2], a[1] + 1000), Some(0), "spawn-{i} stands on the outer floor");
        }
    }

    /// (The Tower's world) The Mausoleum builds: the shaft, a pillar, a
    /// saint's enclosure, the gallery, its spawns on the floor.
    #[test]
    fn the_crypt_builds_with_its_levels_and_spawns() {
        let b = parse(CRYPT).and_then(build).unwrap();
        println!("the crypt: {} blocks, {} ground", b.blocks.len(), b.ground_count);
        for name in ["player", "clone", "rack", "stand", "great-rack", "tower-floor"] {
            assert!(b.anchor(name).is_some(), "the crypt has no `{name}` anchor");
        }
        assert_eq!(b.ground_at(-4800, 0, -9000).map(|y| y < -11_000), Some(true), "the shaft's floor of bones, 12 m down");
        assert_eq!(b.ground_at(0, 0, 0).map(|y| (-11_500..-9_500).contains(&y)), Some(true), "the face looking up out of its water");
        assert_eq!(b.ground_at(0, -9000, 0), Some(-1200), "the bowl's lowest step");
        assert_eq!(b.ground_at(-45000, -18000, 14000), Some(14000), "a burial pillar's capital");
        assert_eq!(b.ground_at(49000, 0, 20000).map(|y| y > 2400), Some(true), "the saint on its plinth");
        assert_eq!(b.ground_at(0, 30000, 3000), Some(0), "the floor between the pillars");
        let n = (1..=99).map_while(|i| b.anchor(&format!("spawn-{i}"))).count();
        assert_eq!(n, 24);
        for i in 1..=n {
            let a = b.anchor(&format!("spawn-{i}")).unwrap();
            assert_eq!(b.ground_at(a[0], a[2], a[1] + 1000), Some(0), "spawn-{i} stands on the floor");
        }
    }

    /// (The root city, slice 1) The tower builds with the city at its
    /// foot: you start on Hall Square, the portal's wicket is open, floor 1
    /// stands on the podium.
    #[test]
    fn the_tower_builds_with_the_root_city_at_its_foot() {
        let b = parse(TOWER).and_then(build).unwrap();
        println!("the tower: {} blocks", b.blocks.len());
        let start = b.anchor("player").unwrap();
        assert_eq!(b.ground_at(start[0], start[2], 1000), Some(160), "Hall Square's paving");
        assert_eq!(b.ground_at(2300, 99500, 10000), Some(8400), "through the portal's wicket");
        // (the Tower widened, 2026-12-20: the hub 45 m further north) the errand's parcel and the smith's first peg on the hub's ground
        let p = crate::gear::PARCEL_AT;
        assert_eq!(b.ground_at(p[0], p[1], 2000).map(|y| (-200..=400).contains(&y)), Some(true), "the parcel's spot by the healer");
        let peg = b.anchor("shop-0").unwrap();
        assert_eq!(b.ground_at(peg[0] + 1000, peg[2], 1000).map(|y| (-200..=400).contains(&y)), Some(true), "the smithy's floor under its first peg");
        assert_eq!(b.ground_at(0, 10000, 10000), Some(8450), "floor 1, on the podium: the avenue's flags");
        assert_eq!(b.ground_at(0, 0, 101000), Some(8450), "under floor 2's deck's middle opening");
        assert_eq!(b.ground_at(-8000, -30000, 100300), Some(100000), "the floor jump spot on deck 2");
        // (the 100 floors, 2026-12-20) the jump spots up the lean: floor 60
        // in the open side, floor 99 in the spire,
        // the roof in the boss's chamber
        assert_eq!(b.ground_at(-8000 + 7000, -30000, 60 * 96_000 + 4000 + 300), Some(60 * 96_000 + 4000), "floor 60's jump spot");
        assert_eq!(b.ground_at(-8000 + 35000, -30000, 99 * 96_000 + 4000 + 300), Some(99 * 96_000 + 4000), "floor 99's jump spot");
        assert_eq!(b.ground_at(-8000 + 36000, -30000, 100 * 96_000 + 4000 + 300), Some(100 * 96_000 + 4000), "the roof, in the crown");
        // (one width, 2026-12-20) floor 4's flare out over the first span, and floor 10 near its 76 m wall
        assert_eq!(b.ground_at(0, -60000, 388_000 + 300), Some(388_000), "floor 4's ring over the corbels");
        assert_eq!(b.ground_at(70000, 0, 10 * 96_000 + 4000 + 300), Some(10 * 96_000 + 4000), "floor 10 by its wall");
        // (the Tower's world) the Pit in the south quarter: the ring's floor, a terrace, the street at its rim
        let mid = b.anchor("pit-middle").unwrap();
        assert_eq!(b.ground_at(mid[0], mid[2], 0), Some(-8600), "the ring's floor in the Pit");
        assert_eq!(b.ground_at(mid[0], mid[2] - 30_000, 0).map(|y| (-8600..0).contains(&y)), Some(true), "a terrace down into it");
        assert_eq!(b.ground_at(mid[0] - 27_000, mid[2] + 70_000, 500), Some(0), "the street north of it");
        let start = b.anchor("pit-start").unwrap();
        assert_eq!(b.standing_top(start[0], start[2], 2000), 50, "New Game's start on the Pit's north rim");
        let clone = b.anchor("clone").unwrap();
        assert_eq!(b.standing_top(clone[0], clone[2], 2000), -8600, "your opponent in the Pit's ring");
        // (2026-12-20) the Shooting Gallery's block in the Rag Warren: the
        // street before its gatehouse and in it, the crews' table, the lane
        let gate = b.anchor("gallery-gate").unwrap();
        assert_eq!(b.standing_top(gate[0] + 4000, gate[2], 2000), 0, "the street before the Gallery's gatehouse");
        assert_eq!(b.ground_at(gate[0], gate[2], 1000), Some(0), "in the gatehouse, under its beam");
        let gun = b.anchor("gallery-gun-rifle").unwrap();
        assert_eq!(b.standing_top(gun[0], gun[2], 2000), 0, "before the crews' table");
        assert!(b.solid([gun[0] + 1000, 850, gun[2]]), "the crews' table");
        let theirs = b.anchor("gallery-theirs").unwrap();
        assert_eq!(b.standing_top(theirs[0], theirs[2], 2000), 0, "the opponent's end of the lane");
        let mid = b.anchor("gallery-middle").unwrap();
        assert_eq!(b.standing_top(mid[0], mid[2], 2000), 0, "the lane's floor");
        // (2026-12-23) the inn on Hall Square: its three floors, by its anchors
        for (name, top) in [("inn-hearth-warm", 150), ("keeper-inn", 150), ("inn-bed-1", 4350), ("inn-wenna", 7850)] {
            let a = b.anchor(name).unwrap();
            let got = b.ground_at(a[0], a[2], a[1] + 100);
            assert!(got.is_some_and(|y| (top - 10..=top + 40).contains(&y)), "{name}: {got:?}");
        }
    }

    /// (Shellshock) The yard (the wheel, tools/yard-wheel.py) builds, with
    /// its levels where its doc says, its spawns on the gallery and the
    /// cloister, a prize at each perch's tip and the drop under the edge.
    #[test]
    fn the_yard_builds_with_its_levels_and_spawns() {
        let b = parse(YARD).and_then(build).unwrap();
        println!("the yard: {} blocks", b.blocks.len());
        // (2026-12-23) its paving is worn: a slab lies up to 100 mm off its level
        let near = |y: i32, level: i32, what: &str| assert!((y - level).abs() <= 100, "{what}: {y}, not about {level}");
        for i in 1..=20 {
            let a = b.anchor(&format!("gun-spawn-{i}")).unwrap();
            near(b.standing_top(a[0], a[2], a[1] + 1000), 3000, &format!("gun-spawn-{i} stands on a deck"));
        }
        // (in the keep: two on each of three storeys)
        for (i, level) in (21..=26).zip([9000, 9000, 15000, 15000, 21000, 21000]) {
            let a = b.anchor(&format!("gun-spawn-{i}")).unwrap();
            near(b.ground_at(a[0], a[2], a[1] + 200).unwrap(), level, &format!("gun-spawn-{i} in the keep"));
        }
        for i in 1..=4 {
            let a = b.anchor(&format!("prize-{i}")).unwrap();
            near(b.standing_top(a[0], a[2], a[1] + 1000), 3000, &format!("prize-{i} on its perch's tip"));
        }
        near(b.standing_top(50_000, 0, 1000), 0, "the field");
        // (its soil lies in low mounds, up to 200 mm over its level)
        let soil = b.standing_top(-27_000, 5_000, 1000);
        assert!((-3500..=-3300).contains(&soil), "the sunk garden: {soil}");
        near(b.standing_top(0, 25_000, 4000), 3000, "a bridge over it");
        near(b.standing_top(0, -35_000, 4000), 3000, "the cloister's deck");
        near(b.ground_at(-35_000, 0, 2000).unwrap(), 0, "the covered walk under it");
        near(b.standing_top(64_500, 1_500, 5000), 1500, "halfway up the great steps to the gallery");
        assert_eq!(b.standing_top(-72_000, 0, 5000), b.plan.field[1] + 1000, "a gap in the gallery: the spikes far below");
        // (2026-12-21) by the gap's edge too: its 4 m ground cell was cut
        // there, and a body fallen to the field's bottom was held up onto
        // the ceiling
        assert_eq!(b.standing_top(-74_500, 2_500, 5000), b.plan.field[1] + 1000, "by a gap's edge: the spikes far below");
        let fallen = hold(&b, [-74_500, b.plan.field[1], 2_500], None, 0);
        assert!(fallen[1] <= b.plan.field[1] + 1000, "a fall through a gap stays at the bottom: {fallen:?}");
        near(b.ground_at(8_000, -6_000, 8000).unwrap(), 3000, "inside the keep, on the plinth");
        near(b.ground_at(8_000, 6_000, 14_000).unwrap(), 9000, "the keep's second storey");
        assert_eq!(b.ground_at(12_000, 2_000, 40_000), Some(33_000), "the keep's first roof");
    }

    #[test]
    fn the_plan_builds_to_its_pinned_digest() {
        let b = get();
        assert_eq!((b.blocks.len(), b.ground_count), (76_120, 55_516));
        assert_eq!(b.digest, DIGEST, "a plan change is a format bump: pin the new digest here and in place.test.mjs");
    }

    /// (The yard's weeds) A `soft` material's blocks are built (drawn) but
    /// not in the way: a body stands on the floor through a weed, and on a
    /// stone block of the same size.
    #[test]
    fn soft_blocks_are_built_but_not_in_the_way() {
        let flat = "plan 0\nfield -4000 -1500 -4000 4000 4000 4000\nmaterial floor earth earth 87 92 102 0 1600\nmaterial weed earth grass 108 116 62 22 600\nmaterial stone stone ashlar 150 146 132 10 2300\nsoft weed\nground 250 -1500 4000 0 1 floor floor 4000 0\nbox weed-1 weed 1000 0 1000 1020 200 1020 20 200 20 0 0\nbox stone-1 stone -1020 0 -1020 -1000 200 -1000 20 200 20 0 0\nanchor player 0 0 -2000 0\nanchor clone 0 0 2000 0\nanchor rack 0 0 -3000 0\nanchor stand -3000 0 0 0\n";
        let b = build(parse(flat).unwrap()).unwrap();
        assert_eq!(b.blocks.len(), b.ground_count + 2);
        assert!(!b.solid([1010, 100, 1010]) && b.top(1010, 1010) == 0, "the weed");
        assert!(b.solid([-1010, 100, -1010]) && b.top(-1010, -1010) == 200, "the stone");
    }

    #[test]
    fn the_flat_room_matches_the_page() {
        // place.js's FLAT_TEXT (the old room), built by both
        let flat = "plan 0\nfield -12000 -1500 -12000 12000 12000 12000\nmaterial floor earth earth 87 92 102 0 1600\nmaterial wall stone ashlar 115 120 140 0 2500\nground 250 -1500 4000 0 1 floor floor 4000 0\nbox wall-s wall -14000 -1500 -14000 14000 4000 -12000 2000 500 2000 0 0\nbox wall-n wall -14000 -1500 12000 14000 4000 14000 2000 500 2000 0 0\nbox wall-w wall -14000 -1500 -12000 -12000 4000 12000 2000 500 2000 0 0\nbox wall-e wall 12000 -1500 -12000 14000 4000 12000 2000 500 2000 0 0\nanchor player 0 0 -4000 3142\nanchor clone 0 0 4000 0\nanchor rack 0 0 -12000 0\nanchor stand -12000 0 -4000 0\n";
        let b = build(parse(flat).unwrap()).unwrap();
        assert_eq!((b.blocks.len(), b.digest), (9788, 4_144_291_625));
    }

    #[test]
    fn the_keep_floor_is_level_at_the_middle_and_the_heights_are_there() {
        let b = get();
        // the middle of the keep: flagstone at 0, clear of every part
        for (x, z) in [(0, 0), (0, -1500), (1500, 2500), (3000, 3000), (0, 4000), (-4000, 0), (4000, -4000), (-800, 1200), (300, -2500)] {
            assert_eq!(b.ground_at(x, z, 1000), Some(0), "({x}, {z})");
            assert!(!b.solid([x, 1, z]) && !b.solid([x, 1700, z]), "({x}, {z})");
        }
        assert_eq!(b.top(7000, 0), 3000, "the upper floor");
        assert_eq!(b.top(0, 6000), 1000, "the platform");
        assert_eq!(b.top(-8400, 3000), 3000, "the gallery");
        assert_eq!(b.top(-1000, 2200), 3000, "the bridge");
        assert_eq!(b.ground_at(-1000, 2200, 2000), Some(0), "under the bridge, the floor");
        assert!(b.top(11000, 0) <= -1000, "the hollow under the upper floor's face: a 4 m drop");
        for (x, z) in [(0, -27_500), (0, 27_500), (20_000, -20_000)] {
            assert!(b.top(x, z).abs() <= 150, "the field is level within a step: ({x}, {z})");
        }
    }

    /// (hazards 3) A body set down from above stands on the keep's floor
    /// over the undercroft, not in the cellar; in the open on the ground;
    /// and on the undercroft's floor only where nothing is over it.
    #[test]
    fn a_body_set_down_stands_on_the_highest_top_it_fits_on() {
        let b = get();
        assert_eq!(b.standing_top(0, 4000, 2000), 0);
        assert_eq!(b.standing_top(-5000, -5000, 2000), 0);
        let (x, z) = (0, 27_500);
        assert_eq!(b.standing_top(x, z, 2000), b.top(x, z));
        // under the keep's floor, a body does not fit on the cellar's floor
        // from above: the keep's floor is where it stands
        assert!(b.lowest_top(0, 4000).unwrap() < -2000);
    }

    #[test]
    fn hold_keeps_a_place_the_plan_allows_and_moves_one_it_does_not() {
        let b = get();
        // allowed: on the keep's floor, in the air, on the upper floor
        for p in [[0, 0, 0], [1500, 200, 2500], [0, 1200, 0], [7000, 3000, 0]] {
            assert_eq!(hold(b, p, None, 0), p);
        }
        // outside the field: inside it, by the hull
        assert_eq!(hold(b, [40_000, 0, 0], None, 0)[0], 32_000 - HULL_MM);
        // under the floor: on it
        assert_eq!(hold(b, [0, -300, 0], None, 0), [0, 0, 0]);
        // a step into a stair's tread: on it
        assert_eq!(hold(b, [600, 0, -5800], None, 0), [600, 200, -5800]);
        // in the upper floor's block, from the floor: out of its side
        let p = hold(b, [5300, 0, 0], Some([4000, 0, 0]), 1300);
        assert_eq!(p, [5000 - HULL_MM, 0, 0]);
        // up there with a jump's rise allowed: kept
        assert_eq!(hold(b, [7000, 3000, 0], Some([7000, 3000, 0]), 1300), [7000, 3000, 0]);
        // up on it from the floor in one report: held at the foot
        let p = hold(b, [7000, 3000, 0], Some([4500, 0, 0]), 1300);
        assert!(p[1] < 3000 && !b.solid([p[0], p[1] + 1, p[2]]), "{p:?}");
    }
}
