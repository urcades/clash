//! Weather, slice 1: the grid, and the voxel water on it
//! (docs/superpowers/specs/2026-12-08-weather-design.md, sections 4 and 5).
//!
//! - **The grid** is 20 mm columns ([`VOXEL_MM`]) over the place's field,
//!   counted from its low corner. Each column may hold a stack on each
//!   surface in it (a ledge over the ground: two), a [`GridCell`]: from its
//!   floor (the top of the block it sits on) up, packed snow and ice
//!   (voxels), loose snow and a liquid (hundredths of a mm, [`PER_MM`]: a
//!   liquid carries its level within the top voxel as Minecraft's does)
//!   with its kind and tint. Only stacks that hold something are kept, in
//!   chunks of 100 × 100 columns (2 m); only chunks where something moved
//!   last step, and the chunks beside them, are stepped.
//! - **The floors** come from the place's blocks (not gone, not a
//!   mechanism's: a door or a gate does not hold water), worked out per
//!   chunk when first asked and again when a block changes: each column's
//!   spans (bottom, top, material) by the blocks over its middle.
//! - **The water** flows by the same integer rules on both sides (the
//!   page's `grid.js` is this, line for line), stepped every [`STEP_MS`]: a
//!   stack's liquid keeps an outflow toward each of its four neighbours,
//!   kept `water.keep_pm` per mille a step and pushed by the difference of
//!   the two tops (`water.flow_pm`), never more in all than it holds, none
//!   from a film under `water.film_um`. The neighbour is the next column's
//!   highest floor under its top (off a ledge it falls straight down); a
//!   block across the water's foot there stops it. It soaks into earth and
//!   grass at `water.soak_*_mm_min` (the floor's material's pattern), never
//!   into stone, flag, iron or timber. What reaches a grate (the plan's
//!   `grate` lines) or leaves the field is gone; so is what runs into the
//!   stream's water (a wet basin: its level is the stream's, held by
//!   `water.rs`, and what runs in is carried away).
//! - **Settling and sleep** (slice 1b): soaking, and drying (a film under
//!   `water.dry_um` is gone), happen once a second per chunk ([`SETTLE`]);
//!   a stack at rest runs again only toward a top lower than its own by
//!   more than `water.still_um`, so a pool comes to rest; a stack at rest
//!   whose water and whose neighbours' did not change last step is passed
//!   over (it would find no outflow: an exact saving).
//! - **Who keeps it**: the server, as it keeps the blocks: one [`Host`] per
//!   arena in memory, stepped by each page's connection from its clock,
//!   saved every second it changed (`grid_cells`, `grid_clock`), kept with
//!   the run, cleared by `R` ([`clear`]). The page steps the same rules a
//!   few steps behind; what a body or a hand changes (this slice: a pour,
//!   the test aid) is sent to it as a change at the step it is made
//!   (`gridc`); every [`HASH_EVERY`] steps the server sends its sum
//!   (`gridh`) and a page that differs asks for the whole grid again.
//! - **A body's depth** ([`water_at`]): the stack on the highest floor
//!   under its feet.

use std::collections::{HashMap, HashSet, VecDeque};
use std::hash::{BuildHasherDefault, Hasher};
use std::sync::{Arc, Mutex, OnceLock, Weak};

use fold3::schema::Db;

use crate::matter::Changes;
use crate::place::Built;
use crate::schema::{Arena, ArenaRead, ArenaWrite, GridCell, GridChunk, GridClock};
use crate::tuning;

/// mm: a column's side (the bodies' voxel).
pub const VOXEL_MM: i32 = 20;
/// Columns a chunk's side.
pub const CHUNK: i32 = 100;
const CELLS: usize = (CHUNK * CHUNK) as usize;
/// A stack's heights are kept in hundredths of a mm.
pub const PER_MM: i64 = 100;
/// ms a step.
pub const STEP_MS: u64 = 50;
/// The most steps one tick takes (a page away: the grid waits).
pub const MOST_STEPS: u64 = 10;
/// Steps between the sums sent to the pages.
pub const HASH_EVERY: u64 = 40;
/// Steps between saves.
const SAVE_EVERY: u64 = 20;
/// The liquids' kinds (slice 7 adds the rest). A stack's `kind` is the
/// liquid its `dye` is (the rest of its `water` is water); where two meet,
/// the higher number names the mix (oil over vomit over ooze over blood).
pub const WATER: u8 = 0;
pub const BLOOD: u8 = 1;
pub const OOZE: u8 = 2;
pub const VOMIT: u8 = 3;
pub const OIL: u8 = 4;
/// (Slice 7) Steps between the burning oil's turns (it burns and spreads
/// a column a turn).
pub const FIRE_EVERY: u64 = 2;
/// (Slice 7) A stack's `tint` while its oil burns.
pub const AFLAME: u8 = 255;
/// (Slice 7) mm: the floors a burning stack spreads to beside it, over or
/// under its own.
pub const FIRE_STEP_MM: i32 = 100;
/// mm: a body's feet stand on a floor up to this far over them.
const FEET_MM: i32 = 100;
/// The most pours one connection may make a second.
pub const PER_SECOND: u32 = 4;
/// (Slice 3) The most presses and digs one connection may make a second
/// (both bodies' feet, a lying body, blows; over it they are dropped).
pub const SNOW_PER_SECOND: u32 = 40;
/// (Fix-ups: blood on snow) The most `snowblood` lines one connection may
/// send a second (each up to 32 spots).
pub const STAIN_PER_SECOND: u32 = 20;
/// Steps between a chunk's soaking and drying (a second): a chunk settles
/// at the steps where its key and the step sum to a multiple of this.
pub const SETTLE: u64 = 20;

/// A fast hasher for the grid's small integer keys (the step looks stacks
/// up by the hundred thousand).
#[derive(Default, Clone, Copy)]
pub struct Fx(u64);

impl Hasher for Fx {
    fn finish(&self) -> u64 {
        // (the product's high bits folded down: a stack's key differs from
        // its neighbours' mostly in its high bits)
        self.0 ^ (self.0 >> 32)
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.add(u64::from(b));
        }
    }
    fn write_u32(&mut self, n: u32) {
        self.add(u64::from(n));
    }
    fn write_i32(&mut self, n: i32) {
        self.add(u64::from(n as u32));
    }
    fn write_u64(&mut self, n: u64) {
        self.add(n);
    }
}

impl Fx {
    fn add(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
}

pub type FxMap<K, V> = HashMap<K, V, BuildHasherDefault<Fx>>;
pub type FxSet<K> = HashSet<K, BuildHasherDefault<Fx>>;

/// The `water.*` knobs the grid reads, in its units (hundredths of a mm
/// a step or a minute, per mille).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub flow_pm: i64,
    pub keep_pm: i64,
    pub film: i64,
    /// a film thinner than this dries at its chunk's settling
    pub dry: i64,
    /// a stack at rest starts to run only toward a top lower by more
    pub still: i64,
    /// a minute, by pattern: grass, earth
    pub soak_grass: i64,
    pub soak_earth: i64,
    /// (slice 2) a minute, on every floor (into its joints, and into the
    /// air): counted as dried
    pub seep: i64,
    /// (slice 2) the rain caught by each hollow at full strength: thousandths
    /// of a litre a minute
    pub hollow_ml_min: i64,
    /// (slice 2) the side of the square each hollow gathers from, in chunks
    pub hollow_chunks: i32,
    /// (slice 2) the water a hollow's puddle holds at full strength (ml)
    pub puddle_ml: i64,
    /// (fix 9) the water a catch's pool holds at full strength (ml)
    pub pool_ml: i64,
    /// (slice 3) the snow fallen a minute on open ground at full strength
    /// (mm), and the most that lies (hundredths of a mm)
    pub snow_fall: i64,
    pub snow_most: i64,
    /// (slice 4) the snow drifted into the lee a minute at a full wind (mm),
    /// and the wind's strength under which no snow drifts (per mille)
    pub drift_fall: i64,
    pub drift_least: i64,
    /// (slice 7) the liquids by kind: the film under which blood (ooze and
    /// vomit as blood) and oil do not run, and under which they dry, in
    /// the stack's units (a mixed stack by its share); blood's flow a step
    /// (per mille of water's: it is thicker); the rain on a stained stack
    /// (a minute at full strength: it washes it on); the oil that burns a
    /// minute while aflame and the least that keeps burning
    pub blood_film: i64,
    pub blood_dry: i64,
    pub blood_flow_pm: i64,
    pub oil_film: i64,
    pub oil_dry: i64,
    pub wash: i64,
    pub oil_burn: i64,
    pub oil_least: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs {
            flow_pm: get("water.flow_pm")?,
            keep_pm: get("water.keep_pm")?,
            film: get("water.film_um")? * PER_MM / 1000,
            dry: get("water.dry_um")? * PER_MM / 1000,
            still: get("water.still_um")? * PER_MM / 1000,
            soak_grass: get("water.soak_grass_mm_min")? * PER_MM,
            soak_earth: get("water.soak_earth_mm_min")? * PER_MM,
            seep: tuning::value_in(r, "water.seep_mm_min")? * PER_MM / 1000,
            hollow_ml_min: tuning::value_in(r, "rain.hollow_l_min")?,
            hollow_chunks: i32::try_from((get("rain.hollow_m")? / 2).clamp(1, 64)).unwrap_or(6),
            puddle_ml: tuning::value_in(r, "rain.puddle_l")?,
            pool_ml: tuning::value_in(r, "rain.pool_l")?,
            snow_fall: get("snow.fall_mm_min")?,
            snow_most: get("snow.most_mm")? * PER_MM,
            drift_fall: get("gale.drift_mm_min")?,
            drift_least: get("gale.drift_pm")?.clamp(0, 999),
            blood_film: get("liquid.blood_film_um")? * PER_MM / 1000,
            blood_dry: get("liquid.blood_dry_um")? * PER_MM / 1000,
            blood_flow_pm: get("liquid.blood_flow_pm")?.clamp(0, 1000),
            oil_film: get("liquid.oil_film_um")? * PER_MM / 1000,
            oil_dry: get("liquid.oil_dry_um")? * PER_MM / 1000,
            wash: tuning::value_in(r, "liquid.wash_mm_min")? * PER_MM / 1000,
            oil_burn: tuning::value_in(r, "liquid.oil_burn_mm_min")? * PER_MM / 1000,
            oil_least: get("liquid.oil_least_um")? * PER_MM / 1000,
        })
    }
    pub fn defaults() -> Knobs {
        Knobs {
            flow_pm: 250,
            keep_pm: 900,
            film: 800,
            dry: 600,
            still: 20,
            soak_grass: 200,
            soak_earth: 100,
            seep: 50,
            hollow_ml_min: 3000,
            hollow_chunks: 6,
            puddle_ml: 1000,
            pool_ml: 60000,
            snow_fall: 20,
            snow_most: 500 * PER_MM,
            drift_fall: 40,
            drift_least: 300,
            blood_film: 1000,
            blood_dry: 200,
            blood_flow_pm: 500,
            oil_film: 300,
            oil_dry: 100,
            wash: 600,
            oil_burn: 1200,
            oil_least: 50,
        }
    }
}

/// The place as the grid sees it this step: its blocks and what a fight
/// changed of them, and each basin's level now (mm, the plan's order).
pub struct World<'a> {
    pub b: &'a Built,
    pub ch: &'a Changes,
    pub levels: &'a [i32],
}

/// A change made to the grid at a step (sent to the pages as `gridc`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Change {
    /// liquid poured at (x, y, z) mm: `units` (hundredths of a mm over one
    /// column) spread over the 9 × 9 columns round it, each onto its
    /// highest floor under y + 100 mm.
    Pour { at: [i32; 3], units: i64 },
    /// (slice 2) the rain's strength from this step on, per mille.
    Rain { pm: u16 },
    /// (slice 3) the snowfall's strength from this step on, per mille.
    Snow { pm: u16 },
    /// (slice 3, the test aid) the snow fallen set to `units` (hundredths of
    /// a mm at a full share), every stack's own snow gone with it.
    Fill { units: u32 },
    /// (slice 3) snow pressed under a foot or a body: the columns in the
    /// box round (x, z) mm, `hl` mm along `dir` (a unit vector, per mille)
    /// and `hw` across, whose snow lies on a floor within [`PRESS_MM`] of
    /// y: their loose snow packed, `keep_pm` of it left as packed voxels.
    Press { at: [i32; 3], dir: [i32; 2], hl: i32, hw: i32, keep_pm: i32 },
    /// (slice 3) a blow into the snow at (x, y, z) mm: within `r` mm, up to
    /// `bite` (hundredths of a mm, less toward the rim) knocked out, and
    /// thrown along `dir` (per mille) to land as loose snow 1.5 r on.
    Dig { at: [i32; 3], r: i32, dir: [i32; 2], bite: i32 },
    /// (slice 3) a fire's heat on the snow round (x, y, z) mm: within `r`
    /// mm, up to `units` melted (less toward the rim), `water_pm` of it
    /// left as water on the stack.
    Melt { at: [i32; 3], r: i32, units: i32, water_pm: i32 },
    /// (slice 4) the wind from this step on: its strength (per mille), the
    /// bearing it blows toward (degrees, 0 toward +x, 90 toward +z) and its
    /// gustiness (per mille).
    Wind { pm: u16, dir: u16, gust: u16 },
    /// (slice 5) the fog from this step on: its density (per mille; the
    /// pages work out its banks and its lie from the grid's clock).
    Fog { pm: u16 },
    /// (slice 7) a liquid of `kind` spilt at (x, y, z) mm: `units` spread
    /// over the 3 × 3 columns round it, each onto its highest floor under
    /// y + 100 mm (blood bled, oil run off a top, vomit; the test aid).
    Spill { at: [i32; 3], units: i64, kind: u8 },
    /// (slice 7) a flame at (x, y, z) mm lights the oil within `r` mm whose
    /// floor is within [`PRESS_MM`] of y.
    Ignite { at: [i32; 3], r: i32 },
    /// (fix-ups: blood on snow) a liquid of `kind` landed on the snow at
    /// up to [`STAIN_SPOTS`] spots, the first `count` of `spots` (x, y, z
    /// mm, y its surface, and how much, 1..=15), each on its column's snow
    /// (`Grid::stain`: the four round it take a share as it soaks in).
    Stain { kind: u8, count: u8, spots: [[i32; 4]; STAIN_SPOTS] },
}

impl Change {
    pub fn line(&self, step: u64) -> String {
        match self {
            Change::Pour { at, units } => format!("gridc {step} pour {} {} {} {units}", at[0], at[1], at[2]),
            Change::Rain { pm } => format!("gridc {step} rain {pm}"),
            Change::Snow { pm } => format!("gridc {step} snow {pm}"),
            Change::Fill { units } => format!("gridc {step} fill {units}"),
            Change::Press { at, dir, hl, hw, keep_pm } => format!("gridc {step} press {} {} {} {} {} {hl} {hw} {keep_pm}", at[0], at[1], at[2], dir[0], dir[1]),
            Change::Dig { at, r, dir, bite } => format!("gridc {step} dig {} {} {} {r} {} {} {bite}", at[0], at[1], at[2], dir[0], dir[1]),
            Change::Melt { at, r, units, water_pm } => format!("gridc {step} melt {} {} {} {r} {units} {water_pm}", at[0], at[1], at[2]),
            Change::Wind { pm, dir, gust } => format!("gridc {step} wind {pm} {dir} {gust}"),
            Change::Fog { pm } => format!("gridc {step} fog {pm}"),
            Change::Spill { at, units, kind } => format!("gridc {step} spill {} {} {} {units} {kind}", at[0], at[1], at[2]),
            Change::Ignite { at, r } => format!("gridc {step} ignite {} {} {} {r}", at[0], at[1], at[2]),
            Change::Stain { kind, count, spots } => {
                let mut out = format!("gridc {step} stain {kind}");
                for s in spots.iter().take(usize::from(*count)) {
                    out.push_str(&format!(" {} {} {} {}", s[0], s[1], s[2], s[3]));
                }
                out
            }
        }
    }
}

/// (Slice 3) The snow's rules' constants (the same in grid.js): a 20 mm
/// voxel in hundredths of a mm; a column's share of the snow falls toward
/// a wall (a column [`WALL_MM`] or more higher) within [`SHELTER`] columns,
/// [`SHELTER_PM`] per mille a column nearer; the fallen snow's lie varies
/// over a lattice of [`NOISE`] columns (a smooth mix, in steps); the
/// floors a press, a blow or a fire's heat reaches (mm from its height);
/// a minute's steps times a full strength; steps between a fire's melts.
pub const VOX: i64 = VOXEL_MM as i64 * PER_MM;
pub const SHELTER: i32 = 5;
pub const WALL_MM: i32 = 300;
pub const SHELTER_PM: i32 = 150;
pub const NOISE: i32 = 150;
pub const PRESS_MM: i32 = 400;
pub const MELT_MM: i32 = 1000;
const FALL_PER: i64 = 1_200_000;
pub const MELT_EVERY: u64 = 40;
/// (Fix-ups: blood on snow, the same in grid.js) a stain lands on snow
/// lying on a floor at most this far under where it landed (mm); a spill
/// stains 1 a this many units (a millilitre), 1 to 6 at once; a stain
/// under this much snow fallen since (at a full share, hundredths of a mm)
/// is buried, and new blood starts it again.
pub const STAIN_OVER_MM: i32 = 800;
pub const SPILL_STAIN: i64 = 250;
pub const STAIN_BURIED: u32 = 1500;
/// (Fix-ups) The most spots one `Change::Stain` carries.
pub const STAIN_SPOTS: usize = 8;
/// (Slice 4) The drifts' rule's constants (the same in grid.js): a column
/// in the lee of a wall (a column [`WALL_MM`] higher upwind, looked for
/// every [`LEE_STEP`] columns out to [`LEE_COLS`]) takes the snow drifted
/// at up to [`LEE_PM`] per mille right behind it, less farther off; open
/// ground gives [`OPEN_PM`] per mille of it; drifts wear away
/// [`ERODE`] times as fast as they build when the wind turns; the
/// octants' steps, the first toward +x, turning toward +z.
pub const LEE_COLS: i32 = 75;
pub const LEE_STEP: i32 = 4;
pub const LEE_PM: i32 = 1500;
pub const OPEN_PM: i32 = 150;
pub const ERODE: i64 = 4;
pub const OCTANTS: [(i32, i32); 8] = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)];
/// (a lee share not worked out yet)
const NO_LEE: i16 = i16::MIN;

/// (Slice 4) The octant a bearing (degrees) falls in.
pub fn octant(dir: u16) -> u8 {
    (((u32::from(dir) % 360 + 22) / 45) % 8) as u8
}

/// (no block over a column)
const NO_TOP: i32 = i32::MIN;
/// (a share not worked out yet)
const NO_SHARE: u16 = u16::MAX;

/// (Slice 3) A chunk's columns' highest tops (mm, [`NO_TOP`] none) and
/// their materials: where the snow lies.
struct Tops {
    top: Vec<i32>,
    mat: Vec<u8>,
}

/// (Slice 2) A hollow: a column the rain round it gathers into, and its top
/// (mm).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hollow {
    pub i: i32,
    pub k: i32,
    pub top: i32,
    /// (fix 9) moved to a `catch`'s point: it fills one pool
    /// (`rain.pool_l`), not a puddle
    pub pool: bool,
}

/// (Slice 2) Candidate columns tried for each square's hollow.
pub const HOLLOW_TRIES: u32 = 12;
/// (Slice 2) Seconds between a hollow's feeds, and steps between one
/// hollow's feed and the next's.
pub const FEED_S: u64 = 10;
pub const FEED_SKEW: u64 = 21;

/// One column's spans: (bottom, top, material) of each block over it.
struct Spans {
    start: Vec<u32>,
    s: Vec<[i32; 3]>,
}

// The inclusive cell rectangle a block covers in one chunk.
struct SpanRect {
    x0: usize,
    x1: usize,
    z0: usize,
    z1: usize,
    span: [i32; 3],
}

impl Spans {
    // Count before filling so a fresh spill needs no heap allocation per
    // column. Fill in block ID order, preserving all overlapping floors.
    fn pack(rects: &[SpanRect]) -> Self {
        let mut start = vec![0u32; CELLS + 1];
        for r in rects {
            for z in r.z0..=r.z1 {
                let row = z * CHUNK as usize;
                for count in &mut start[row + r.x0..=row + r.x1] {
                    *count += 1;
                }
            }
        }
        let mut total = 0;
        for count in &mut start {
            let n = *count;
            *count = total;
            total += n;
        }
        let mut s = vec![[0; 3]; total as usize];
        let mut next = start[..CELLS].to_vec();
        for r in rects {
            for z in r.z0..=r.z1 {
                let row = z * CHUNK as usize;
                for slot in &mut next[row + r.x0..=row + r.x1] {
                    s[*slot as usize] = r.span;
                    *slot += 1;
                }
            }
        }
        Self { start, s }
    }

    fn col(&self, c: usize) -> &[[i32; 3]] {
        &self.s[self.start[c] as usize..self.start[c + 1] as usize]
    }
}

/// The highest top at or under `y` among `spans` (ties: the lower
/// material), with its material; None over nothing.
fn floor_below(spans: &[[i32; 3]], y: i32) -> Option<(i32, i32)> {
    let mut best: Option<(i32, i32)> = None;
    for s in spans {
        if s[1] <= y && best.is_none_or(|(t, m)| s[1] > t || (s[1] == t && s[2] < m)) {
            best = Some((s[1], s[2]));
        }
    }
    best
}

fn solid_at(spans: &[[i32; 3]], h: i32) -> bool {
    spans.iter().any(|s| s[0] < h && s[1] > h)
}

fn ceil_div(a: i32, b: i32) -> i32 {
    -((-a).div_euclid(b))
}

/// A stack's key in its chunk: its column and floor.
pub fn key(col: u16, floor: i32) -> u32 {
    u32::from(col) * 131_072 + (floor.clamp(-65_536, 65_535) + 65_536) as u32
}

fn key_col(k: u32) -> u16 {
    (k / 131_072) as u16
}

fn key_floor(k: u32) -> i32 {
    (k % 131_072) as i32 - 65_536
}

/// A stack's height over its floor: its snow and ice, then its liquid.
fn solid(c: &GridCell) -> i64 {
    (i64::from(c.packed) + i64::from(c.ice)) * i64::from(VOXEL_MM) * PER_MM + i64::from(c.loose)
}

fn top_of(floor: i32, c: Option<&GridCell>) -> i64 {
    i64::from(floor) * PER_MM + c.map_or(0, |c| solid(c) + i64::from(c.water))
}

/// (Slice 7) `base` moved toward `of_kind` by stack `c`'s share of dye.
fn by_share(base: i64, of_kind: i64, c: &GridCell) -> i64 {
    if c.dye == 0 || c.water == 0 {
        return base;
    }
    base + ((of_kind - base) * i64::from(c.dye)).div_euclid(i64::from(c.water))
}

/// (Slice 7) The film under which stack `c` does not run, by its kind
/// and share: blood (and ooze and vomit) stands thicker, oil spreads
/// thinner.
fn film_of(c: &GridCell, k: &Knobs) -> i64 {
    by_share(k.film, if c.kind == OIL { k.oil_film } else { k.blood_film }, c)
}

/// (Slice 7) The film under which stack `c` dries away at its settling.
fn dry_of(c: &GridCell, k: &Knobs) -> i64 {
    by_share(k.dry, if c.kind == OIL { k.oil_dry } else { k.blood_dry }, c)
}

/// (Slice 7) Stack `c`'s push a step (per mille of the difference of the
/// tops): blood runs slower than water and oil.
fn gain_of(c: &GridCell, k: &Knobs) -> i64 {
    if c.kind == OIL {
        k.flow_pm
    } else {
        by_share(k.flow_pm, k.flow_pm * k.blood_flow_pm / 1000, c)
    }
}

/// Where a stack's outflow goes.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Target {
    None,
    Gone,
    Cell(u32, u32),
}

/// The grid.
pub struct Grid {
    pub fx0: i32,
    pub fz0: i32,
    pub fx1: i32,
    pub fz1: i32,
    /// columns across x and z
    pub w: i32,
    pub d: i32,
    cw: i32,
    pub chunks: FxMap<u32, FxMap<u32, GridCell>>,
    active: FxSet<u32>,
    pub step: u64,
    pub epoch: u32,
    pub pending: Vec<(u64, Change)>,
    spans: FxMap<(i32, i32), Spans>,
    grates: Vec<[i32; 4]>,
    /// (the counts: what was poured in, ran out or drained, soaked away,
    /// dried)
    pub poured: i64,
    pub drained: i64,
    pub soaked: i64,
    pub dried: i64,
    /// chunks changed since the last save
    pub dirty: FxSet<u32>,
    /// (the stacks asleep: each column's last step its water, or a
    /// neighbour's, changed, per chunk; a stack at rest not woken since
    /// would find no outflow again, so it is passed over. Everything is
    /// woken once after a load, a block changed or a knob moved.)
    marks: FxMap<u32, Vec<i64>>,
    wake_all: bool,
    knobs_at: Option<Knobs>,
    /// (slice 2) the rain's strength, per mille, and the hollows it gathers
    /// into (worked out when first rained on, again when a block changes or
    /// the square's size does; None: not yet)
    pub rain: u16,
    hollows: Option<(i32, Vec<Hollow>)>,
    /// (slice 3) the snowfall's strength (per mille), the snow fallen on
    /// open ground (hundredths of a mm at a full share) and its remainder;
    /// each chunk's tops and its columns' shares of the fallen snow
    /// ([`NO_SHARE`]: not worked out), kept until a block changes
    pub snow: u16,
    pub fallen: u32,
    pub fall_rem: u32,
    tops: FxMap<(i32, i32), Tops>,
    shares: FxMap<(i32, i32), Vec<u16>>,
    /// (slice 4) the wind: its strength (per mille), the bearing it blows
    /// toward (degrees: 0 toward +x, 90 toward +z) and its gustiness (per
    /// mille); the snow drifted (hundredths of a mm at a lee share of 1000),
    /// its remainder, and the octant it drifts toward; each chunk's lee
    /// shares for that octant ([`NO_LEE`]: not worked out)
    pub wind: u16,
    pub wind_dir: u16,
    pub gust: u16,
    pub drifted: u32,
    pub drift_rem: u32,
    pub drift_oct: u8,
    lees: FxMap<(i32, i32), Vec<i16>>,
    /// (slice 5) the fog's density (per mille): its banks, its lie low and
    /// its thinning in the wind are the pages' (fog.js), from the clock
    pub fog: u16,
    /// (slice 7) the chunks with oil aflame
    pub burning: FxSet<u32>,
}

impl Grid {
    pub fn new(b: &Built) -> Grid {
        let [fx0, _, fz0, fx1, _, fz1] = b.plan.field;
        let (w, d) = (ceil_div(fx1 - fx0, VOXEL_MM), ceil_div(fz1 - fz0, VOXEL_MM));
        Grid {
            fx0,
            fz0,
            fx1,
            fz1,
            w,
            d,
            cw: ceil_div(w, CHUNK),
            chunks: FxMap::default(),
            active: FxSet::default(),
            step: 0,
            epoch: 0,
            pending: Vec::new(),
            spans: FxMap::default(),
            grates: b.plan.grates.iter().map(|g| g.at).collect(),
            poured: 0,
            drained: 0,
            soaked: 0,
            dried: 0,
            dirty: FxSet::default(),
            marks: FxMap::default(),
            wake_all: true,
            knobs_at: None,
            rain: 0,
            hollows: None,
            snow: 0,
            fallen: 0,
            fall_rem: 0,
            tops: FxMap::default(),
            shares: FxMap::default(),
            wind: 0,
            wind_dir: 0,
            gust: 0,
            drifted: 0,
            drift_rem: 0,
            drift_oct: 0,
            fog: 0,
            lees: FxMap::default(),
            burning: FxSet::default(),
        }
    }

    /// The chunk key of in-field column (i, k).
    fn chunk_of(&self, i: i32, k: i32) -> u32 {
        ((k / CHUNK) * self.cw + i / CHUNK) as u32
    }

    fn col_of(i: i32, k: i32) -> u16 {
        (k.rem_euclid(CHUNK) * CHUNK + i.rem_euclid(CHUNK)) as u16
    }

    fn in_field(&self, i: i32, k: i32) -> bool {
        i >= 0 && k >= 0 && i < self.w && k < self.d
    }

    /// Column (i, k) of chunk `ck`'s column `col`.
    fn ik(&self, ck: u32, col: u16) -> (i32, i32) {
        let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
        (cx * CHUNK + i32::from(col) % CHUNK, cz * CHUNK + i32::from(col) / CHUNK)
    }

    /// The column holding (x, z) mm.
    pub fn column(&self, x: i32, z: i32) -> (i32, i32) {
        ((x - self.fx0).div_euclid(VOXEL_MM), (z - self.fz0).div_euclid(VOXEL_MM))
    }

    /// (Shellshock lag) Forget the floors round blocks `ids` only (they
    /// broke or fell): their chunks' spans and tops and the ring round
    /// them, the snow's shares and lees and the hollows (worked out again
    /// when next needed), and wake the water there.
    pub fn blocks_changed(&mut self, b: &crate::place::Built, ids: &[u32]) {
        let half = VOXEL_MM / 2;
        let mut near: FxSet<(i32, i32)> = FxSet::default();
        for &id in ids {
            let Some(k) = b.block(id) else { continue };
            let (i0, k0) = self.column(k[0] - half, k[2] - half);
            let (i1, k1) = self.column(k[3] + half, k[5] + half);
            for cz in k0.div_euclid(CHUNK) - 1..=k1.div_euclid(CHUNK) + 1 {
                for cx in i0.div_euclid(CHUNK) - 1..=i1.div_euclid(CHUNK) + 1 {
                    near.insert((cx, cz));
                }
            }
        }
        for c in &near {
            self.spans.remove(c);
            self.tops.remove(c);
            if c.0 >= 0 && c.1 >= 0 && c.0 < self.cw {
                let ck = (c.1 * self.cw + c.0) as u32;
                if self.chunks.contains_key(&ck) {
                    self.active.insert(ck);
                    self.marks.insert(ck, vec![self.step as i64; CELLS]);
                }
            }
        }
        self.hollows = None;
        self.shares.clear();
        self.lees.clear();
    }

    /// Forget the floors (a block changed).
    pub fn place_changed(&mut self) {
        self.spans.clear();
        self.hollows = None;
        self.tops.clear();
        self.lees.clear();
        self.shares.clear();
        self.active.extend(self.chunks.keys().copied());
        self.wake_all = true;
    }

    /// Column (i, k) and its four neighbours woken at step `s` (their water
    /// may move next step).
    fn wake(&mut self, i: i32, k: i32, s: i64) {
        let (a, c) = (i.rem_euclid(CHUNK), k.rem_euclid(CHUNK));
        if a > 0 && c > 0 && a < CHUNK - 1 && c < CHUNK - 1 && self.in_field(i, k) && i < self.w - 1 && k < self.d - 1 {
            let m = self.marks.entry(self.chunk_of(i, k)).or_insert_with(|| vec![-1; CELLS]);
            let q = (c * CHUNK + a) as usize;
            let w = CHUNK as usize;
            m[q] = s;
            m[q - 1] = s;
            m[q + 1] = s;
            m[q - w] = s;
            m[q + w] = s;
            return;
        }
        for (di, dk) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)] {
            let (ni, nk) = (i + di, k + dk);
            if !self.in_field(ni, nk) {
                continue;
            }
            let m = self.marks.entry(self.chunk_of(ni, nk)).or_insert_with(|| vec![-1; CELLS]);
            m[usize::from(Self::col_of(ni, nk))] = s;
        }
    }

    /// Whether chunk `ck`'s box (and a column round it) meets any of
    /// `boxes` ([x0, z0, x1, z1] mm).
    fn chunk_meets(&self, ck: u32, boxes: impl Iterator<Item = [i32; 4]>) -> bool {
        let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
        let (x0, z0) = (self.fx0 + cx * CHUNK * VOXEL_MM - VOXEL_MM, self.fz0 + cz * CHUNK * VOXEL_MM - VOXEL_MM);
        let (x1, z1) = (x0 + (CHUNK + 2) * VOXEL_MM, z0 + (CHUNK + 2) * VOXEL_MM);
        let mut boxes = boxes;
        boxes.any(|a| a[0] < x1 && a[2] > x0 && a[1] < z1 && a[3] > z0)
    }

    /// The spans of column (i, k), worked out already (`ensure_spans`).
    fn spans_ro(&self, i: i32, k: i32) -> &[[i32; 3]] {
        let c = (k.rem_euclid(CHUNK) * CHUNK + i.rem_euclid(CHUNK)) as usize;
        self.spans[&(i.div_euclid(CHUNK), k.div_euclid(CHUNK))].col(c)
    }

    fn spans_for(&mut self, w: &World<'_>, i: i32, k: i32) -> &Spans {
        let c = (i.div_euclid(CHUNK), k.div_euclid(CHUNK));
        if !self.spans.contains_key(&c) {
            let s = self.build_spans(w, c.0, c.1);
            self.spans.insert(c, s);
        }
        &self.spans[&c]
    }

    fn build_spans(&self, w: &World<'_>, cx: i32, cz: i32) -> Spans {
        let (i0, k0) = (cx * CHUNK, cz * CHUNK);
        let (x0, z0) = (self.fx0 + i0 * VOXEL_MM, self.fz0 + k0 * VOXEL_MM);
        let (x1, z1) = (x0 + CHUNK * VOXEL_MM, z0 + CHUNK * VOXEL_MM);
        let mut ids = Vec::new();
        w.b.near_ids(x0, z0, x1, z1, |id| ids.push(id));
        ids.sort_unstable();
        ids.dedup();
        let mut rects = Vec::with_capacity(ids.len());
        let half = VOXEL_MM / 2;
        for id in ids {
            if w.b.mech_of.get(id as usize).copied().flatten().is_some() {
                continue;
            }
            let Some(bx) = crate::matter::box_of(w.b, w.ch, id) else { continue };
            let m = w.b.block(id).map_or(0, |k| k[6]);
            let a0 = ceil_div(bx[0] - self.fx0 - half, VOXEL_MM).max(i0);
            let a1 = (ceil_div(bx[3] - self.fx0 - half, VOXEL_MM) - 1).min(i0 + CHUNK - 1);
            let c0 = ceil_div(bx[2] - self.fz0 - half, VOXEL_MM).max(k0);
            let c1 = (ceil_div(bx[5] - self.fz0 - half, VOXEL_MM) - 1).min(k0 + CHUNK - 1);
            if a0 <= a1 && c0 <= c1 {
                rects.push(SpanRect {
                    x0: (a0 - i0) as usize,
                    x1: (a1 - i0) as usize,
                    z0: (c0 - k0) as usize,
                    z1: (c1 - k0) as usize,
                    span: [bx[1], bx[4], m],
                });
            }
        }
        Spans::pack(&rects)
    }

    /// Column (i, k)'s spans (any column, in the field or not).
    fn col_spans<'s>(&'s mut self, w: &World<'_>, i: i32, k: i32) -> &'s [[i32; 3]] {
        let c = (k.rem_euclid(CHUNK) * CHUNK + i.rem_euclid(CHUNK)) as usize;
        self.spans_for(w, i, k).col(c)
    }

    fn in_grate(&self, i: i32, k: i32) -> bool {
        let (x, z) = (self.fx0 + i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + k * VOXEL_MM + VOXEL_MM / 2);
        self.grates.iter().any(|g| x >= g[0] && x < g[2] && z >= g[1] && z < g[3])
    }

    /// The level (mm) of the wet basin whose footprint holds column (i, k),
    /// if any.
    fn held(&self, w: &World<'_>, i: i32, k: i32) -> Option<i32> {
        let (x, z) = (self.fx0 + i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + k * VOXEL_MM + VOXEL_MM / 2);
        for (n, bs) in w.b.plan.basins.iter().enumerate() {
            if x >= bs.at[0] && x < bs.at[2] && z >= bs.at[1] && z < bs.at[3] {
                let l = w.levels.get(n).copied().unwrap_or(bs.level);
                return (l > bs.bottom).then_some(l);
            }
        }
        None
    }

    pub fn cell(&self, ck: u32, k: u32) -> Option<&GridCell> {
        self.chunks.get(&ck).and_then(|c| c.get(&k))
    }

    /// Whether anything is on the grid (or about to be).
    pub fn is_empty(&self) -> bool {
        self.chunks.is_empty() && self.pending.is_empty() && self.rain == 0 && self.snow == 0 && !(self.fallen > 0 && self.wind > 0)
    }

    /// The liquid on the grid, in all (hundredths of a mm over a column).
    pub fn stored(&self) -> i64 {
        self.chunks.values().flat_map(|c| c.values()).map(|c| i64::from(c.water)).sum()
    }

    /// Add `units` of water to the stack on column (i, k)'s highest floor
    /// at or under `y`; none outside the field or over nothing.
    fn add(&mut self, w: &World<'_>, i: i32, k: i32, y: i32, units: i64) {
        self.add_as(w, i, k, y, units, WATER);
    }

    /// (Slice 7) Add `units` of a liquid of `kind` (water: none of it dye).
    fn add_as(&mut self, w: &World<'_>, i: i32, k: i32, y: i32, units: i64, kind: u8) {
        if units <= 0 || !self.in_field(i, k) {
            return;
        }
        let Some((f, m)) = floor_below(self.col_spans(w, i, k), y) else { return };
        let ck = self.chunk_of(i, k);
        let cell = self.chunks.entry(ck).or_default().entry(key(Self::col_of(i, k), f)).or_insert(GridCell {
            col: Self::col_of(i, k),
            floor: f,
            mat: u8::try_from(m).unwrap_or(255),
            kind: WATER,
            ..GridCell::default()
        });
        cell.water = u32::try_from(i64::from(cell.water) + units).unwrap_or(u32::MAX);
        if kind != WATER {
            cell.kind = if cell.dye == 0 { kind } else { cell.kind.max(kind) };
            cell.dye = u32::try_from(i64::from(cell.dye) + units).unwrap_or(u32::MAX).min(cell.water);
        }
        self.poured += units;
        self.active.insert(ck);
        self.dirty.insert(ck);
        // (made at the coming step: woken for it)
        self.wake(i, k, (self.step + 1) as i64);
    }

    fn apply(&mut self, w: &World<'_>, c: Change, k: &Knobs) {
        match c {
            Change::Pour { at, units } => {
                let (ci, ck) = self.column(at[0], at[2]);
                let each = units / 81;
                for dk in -4..=4 {
                    for di in -4..=4 {
                        let extra = if di == 0 && dk == 0 { units - each * 81 } else { 0 };
                        self.add(w, ci + di, ck + dk, at[1] + FEET_MM, each + extra);
                    }
                }
            }
            Change::Spill { at, units, kind } => {
                let (ci, ck) = self.column(at[0], at[2]);
                let each = units / 9;
                for dk in -1..=1 {
                    for di in -1..=1 {
                        let extra = if di == 0 && dk == 0 { units - each * 9 } else { 0 };
                        self.add_as(w, ci + di, ck + dk, at[1] + FEET_MM, each + extra, kind.min(OIL));
                    }
                }
                // (fix-ups: blood on snow) and where snow lies, it is stained
                // (a pool's heart under a body: more as more is spilt)
                if kind != WATER {
                    let n = u8::try_from((units / SPILL_STAIN).clamp(1, 6)).unwrap_or(1);
                    self.stain(w, ci, ck, at[1], kind.min(OIL), n, k.snow_most, true);
                }
            }
            Change::Stain { kind, count, spots } => {
                for s in spots.iter().take(usize::from(count)) {
                    let (ci, ck) = self.column(s[0], s[2]);
                    self.stain(w, ci, ck, s[1], kind.clamp(1, OIL), u8::try_from(s[3].clamp(1, 15)).unwrap_or(1), k.snow_most, false);
                }
            }
            Change::Ignite { at, r } => self.ignite(w, at, r, k),
            Change::Rain { pm } => self.rain = pm.min(1000),
            Change::Snow { pm } => self.snow = pm.min(1000),
            Change::Wind { pm, dir, gust } => (self.wind, self.wind_dir, self.gust) = (pm.min(1000), dir % 360, gust.min(1000)),
            Change::Fog { pm } => self.fog = pm.min(1000),
            Change::Fill { units } => {
                self.fallen = units;
                self.fall_rem = 0;
                (self.drifted, self.drift_rem) = (0, 0);
                let cks: Vec<u32> = self.chunks.keys().copied().collect();
                for ck in cks {
                    let chunk = self.chunks.get_mut(&ck).unwrap();
                    let mut changed = false;
                    for c in chunk.values_mut() {
                        if c.fell > 0 || c.packed > 0 || c.loose > 0 || c.stain > 0 {
                            (c.packed, c.loose, c.fell, c.stain, c.bled) = (0, 0, 0, 0, 0);
                            changed = true;
                        }
                    }
                    chunk.retain(|_, c| c.water > 0 || c.flow != [0; 4] || c.ice > 0);
                    if changed {
                        self.dirty.insert(ck);
                    }
                    if chunk.is_empty() {
                        self.chunks.remove(&ck);
                        self.marks.remove(&ck);
                    }
                }
            }
            Change::Press { at, dir, hl, hw, keep_pm } => self.press(w, at, dir, hl, hw, keep_pm, k.snow_most),
            Change::Dig { at, r, dir, bite } => self.dig(w, at, r, dir, bite, k.snow_most),
            Change::Melt { at, r, units, water_pm } => self.melt(w, at, r, units, water_pm, k.snow_most),
        }
    }

    // ---- (slice 7) the liquids: oil aflame ----

    /// A flame at `at` lights the oil within `r` mm (its stacks whose floor
    /// is within [`PRESS_MM`] of its height and that hold at least
    /// `liquid.oil_least_um` of oil).
    fn ignite(&mut self, w: &World<'_>, at: [i32; 3], r: i32, k: &Knobs) {
        let r2 = i64::from(r) * i64::from(r);
        for (i, kz, rx, rz) in self.columns_round(at[0], at[2], r.max(0)) {
            if i64::from(rx) * i64::from(rx) + i64::from(rz) * i64::from(rz) >= r2 {
                continue;
            }
            let Some((f, _)) = floor_below(self.col_spans(w, i, kz), at[1] + PRESS_MM) else { continue };
            if (f - at[1]).abs() > PRESS_MM {
                continue;
            }
            self.light(self.chunk_of(i, kz), key(Self::col_of(i, kz), f), k);
        }
    }

    /// Stack `kk` of chunk `ck` set aflame, if it holds oil enough and is
    /// not already.
    fn light(&mut self, ck: u32, kk: u32, k: &Knobs) {
        let Some(c) = self.chunks.get_mut(&ck).and_then(|ch| ch.get_mut(&kk)) else { return };
        if c.kind == OIL && i64::from(c.dye) >= k.oil_least && c.tint == 0 {
            c.tint = AFLAME;
            self.burning.insert(ck);
            self.dirty.insert(ck);
            self.active.insert(ck);
        }
    }

    /// The oil aflame, every [`FIRE_EVERY`] steps: each burning stack burns
    /// `liquid.oil_burn_mm_min` of its oil (counted as dried), goes out
    /// under `liquid.oil_least_um` (or if it is no longer oil), and lights
    /// the oil beside it (on a floor within [`FIRE_STEP_MM`] of its own).
    /// Order-free: the stacks lit are lit after every stack has burnt.
    fn burn(&mut self, w: &World<'_>, s: u64, k: &Knobs) {
        if self.burning.is_empty() || !s.is_multiple_of(FIRE_EVERY) {
            return;
        }
        let si = s as i64;
        let per = (k.oil_burn * (FIRE_EVERY * STEP_MS) as i64 / 60_000).max(1);
        let cw = self.cw;
        let mut cks: Vec<u32> = self.burning.iter().copied().collect();
        cks.sort_unstable();
        let mut beside: Vec<(i32, i32, i32)> = Vec::new();
        let mut woke: Vec<(i32, i32)> = Vec::new();
        for ck in cks {
            let Some(chunk) = self.chunks.get_mut(&ck) else {
                self.burning.remove(&ck);
                continue;
            };
            let (ci0, ck0) = ((ck as i32 % cw) * CHUNK, (ck as i32 / cw) * CHUNK);
            let mut any = false;
            for c in chunk.values_mut() {
                if c.tint == 0 {
                    continue;
                }
                if c.kind != OIL || i64::from(c.dye) < k.oil_least {
                    c.tint = 0;
                    continue;
                }
                let b = u32::try_from(per.min(i64::from(c.dye))).unwrap_or(0);
                c.dye -= b;
                c.water -= b;
                self.dried += i64::from(b);
                let (i, kz) = (ci0 + i32::from(c.col) % CHUNK, ck0 + i32::from(c.col) / CHUNK);
                woke.push((i, kz));
                if i64::from(c.dye) < k.oil_least {
                    c.tint = 0;
                    continue;
                }
                any = true;
                beside.push((i, kz, c.floor));
            }
            self.dirty.insert(ck);
            self.active.insert(ck);
            if !any {
                self.burning.remove(&ck);
            }
        }
        for (i, kz) in woke {
            self.wake(i, kz, si);
        }
        let mut lit: Vec<(u32, u32)> = Vec::new();
        for (i, kz, f) in beside {
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                let (ni, nk) = (i + dx, kz + dz);
                if !self.in_field(ni, nk) {
                    continue;
                }
                let Some((nf, _)) = floor_below(self.col_spans(w, ni, nk), f + FIRE_STEP_MM) else { continue };
                if nf < f - FIRE_STEP_MM {
                    continue;
                }
                lit.push((self.chunk_of(ni, nk), key(Self::col_of(ni, nk), nf)));
            }
        }
        for (ck, kk) in lit {
            self.light(ck, kk, k);
        }
    }

    /// The oil aflame, as boxes (mm: x0 y0 z0 x1 y1 z1), one for each
    /// 200 mm square holding burning stacks (its highest floor, 20 mm up),
    /// at most 64, in order: the fire's sources (`fire.rs`) and the flames
    /// drawn.
    pub fn flames(&self) -> Vec<[i32; 6]> {
        let mut cells: std::collections::BTreeMap<(i32, i32), i32> = std::collections::BTreeMap::new();
        for &ck in &self.burning {
            let Some(chunk) = self.chunks.get(&ck) else { continue };
            for c in chunk.values() {
                if c.tint == 0 {
                    continue;
                }
                let (i, kz) = self.ik(ck, c.col);
                let e = cells.entry((kz.div_euclid(10), i.div_euclid(10))).or_insert(i32::MIN);
                *e = (*e).max(c.floor);
            }
        }
        cells
            .into_iter()
            .take(64)
            .map(|((gk, gi), f)| {
                let (x0, z0) = (self.fx0 + gi * 10 * VOXEL_MM, self.fz0 + gk * 10 * VOXEL_MM);
                [x0, f, z0, x0 + 10 * VOXEL_MM, f + VOXEL_MM, z0 + 10 * VOXEL_MM]
            })
            .collect()
    }

    /// Whether oil not aflame (at least `least`) lies within `r` mm of `p`
    /// on a floor within [`PRESS_MM`] of its height.
    pub fn unlit_oil_near(&self, p: [i32; 3], r: i32, least: i64) -> bool {
        let (i0, k0) = self.column(p[0] - r, p[2] - r);
        let (i1, k1) = self.column(p[0] + r, p[2] + r);
        let (i0, k0, i1, k1) = (i0.max(0), k0.max(0), i1.min(self.w - 1), k1.min(self.d - 1));
        if i0 > i1 || k0 > k1 {
            return false;
        }
        let r2 = i64::from(r) * i64::from(r);
        for cz in k0 / CHUNK..=k1 / CHUNK {
            for cx in i0 / CHUNK..=i1 / CHUNK {
                let Some(chunk) = self.chunks.get(&((cz * self.cw + cx) as u32)) else { continue };
                for c in chunk.values() {
                    if c.kind != OIL || c.tint != 0 || i64::from(c.dye) < least || (c.floor - p[1]).abs() > PRESS_MM {
                        continue;
                    }
                    let (i, kz) = (cx * CHUNK + i32::from(c.col) % CHUNK, cz * CHUNK + i32::from(c.col) / CHUNK);
                    let (dx, dz) = (i64::from(self.fx0 + i * VOXEL_MM + VOXEL_MM / 2 - p[0]), i64::from(self.fz0 + kz * VOXEL_MM + VOXEL_MM / 2 - p[2]));
                    if dx * dx + dz * dz < r2 {
                        return true;
                    }
                }
            }
        }
        false
    }

    // ---- (slice 3) the snow ----

    /// Chunk (cx, cz)'s tops, worked out when first asked.
    fn tops_for(&mut self, w: &World<'_>, cx: i32, cz: i32) -> &Tops {
        if !self.tops.contains_key(&(cx, cz)) {
            let sp = self.spans_for(w, cx * CHUNK, cz * CHUNK);
            let mut t = Tops { top: vec![NO_TOP; CELLS], mat: vec![0; CELLS] };
            for c in 0..CELLS {
                if let Some((f, m)) = floor_below(sp.col(c), i32::MAX) {
                    t.top[c] = f;
                    t.mat[c] = u8::try_from(m).unwrap_or(255);
                }
            }
            self.tops.insert((cx, cz), t);
        }
        &self.tops[&(cx, cz)]
    }

    /// Column (i, k)'s highest top (mm) and its material: where its snow
    /// lies; None over nothing or out of the field.
    pub fn top_at(&mut self, w: &World<'_>, i: i32, k: i32) -> Option<(i32, u8)> {
        if !self.in_field(i, k) {
            return None;
        }
        let c = Self::col_of(i, k) as usize;
        let t = self.tops_for(w, i.div_euclid(CHUNK), k.div_euclid(CHUNK));
        (t.top[c] != NO_TOP).then(|| (t.top[c], t.mat[c]))
    }

    /// The fallen snow's lie over a lattice of [`NOISE`] columns: a smooth
    /// mix of its corners' draws, in four steps (per mille of the share).
    fn lie(i: i32, k: i32) -> i32 {
        let (li, lk, fx, fz) = (i.div_euclid(NOISE), k.div_euclid(NOISE), i64::from(i.rem_euclid(NOISE)), i64::from(k.rem_euclid(NOISE)));
        let v = |a: i32, b: i32| i64::from(mix(mix(0x5a0f_11ce, a as u32), b as u32) % 1000);
        let l = i64::from(NOISE);
        let n = ((v(li, lk) * (l - fx) + v(li + 1, lk) * fx) * (l - fz) + (v(li, lk + 1) * (l - fx) + v(li + 1, lk + 1) * fx) * fz) / (l * l);
        if n >= 720 {
            120
        } else if n >= 620 {
            60
        } else if n < 180 {
            -60
        } else {
            0
        }
    }

    /// Column (i, k)'s share of the fallen snow (per mille): none over
    /// nothing, on water, a grate or a basin; less near a wall (a column
    /// [`WALL_MM`] higher within [`SHELTER`] columns: [`SHELTER_PM`] a
    /// column nearer); more or less by its lie.
    pub fn share_at(&mut self, w: &World<'_>, i: i32, k: i32) -> u16 {
        if !self.in_field(i, k) {
            return 0;
        }
        let (cx, cz, c) = (i.div_euclid(CHUNK), k.div_euclid(CHUNK), Self::col_of(i, k) as usize);
        if let Some(v) = self.shares.get(&(cx, cz)).map(|s| s[c])
            && v != NO_SHARE
        {
            return v;
        }
        let v = self.share_of(w, i, k);
        self.shares.entry((cx, cz)).or_insert_with(|| vec![NO_SHARE; CELLS])[c] = v;
        v
    }

    fn share_of(&mut self, w: &World<'_>, i: i32, k: i32) -> u16 {
        let Some((t, m)) = self.top_at(w, i, k) else { return 0 };
        if w.b.plan.materials.get(usize::from(m)).is_some_and(|mm| mm.pattern == "water") || self.in_grate(i, k) {
            return 0;
        }
        let (x, z) = (self.fx0 + i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + k * VOXEL_MM + VOXEL_MM / 2);
        if w.b.plan.basins.iter().any(|bs| x >= bs.at[0] && x < bs.at[2] && z >= bs.at[1] && z < bs.at[3]) {
            return 0;
        }
        let mut near = 0;
        'out: for d in 1..=SHELTER {
            for (dx, dz) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                if self.top_at(w, i + dx * d, k + dz * d).is_some_and(|(n, _)| n >= t + WALL_MM) {
                    near = d;
                    break 'out;
                }
            }
        }
        let shelter = if near > 0 { (SHELTER + 1 - near) * SHELTER_PM } else { 0 };
        u16::try_from((1000 + Self::lie(i, k) - shelter).clamp(0, 1200)).unwrap_or(0)
    }

    /// The snow on a column whose share is `s` and whose stack on its top
    /// is `c` (hundredths of a mm): the fallen snow's share (at most
    /// `snow.most_mm`), or a stack's own (`fell`): its packed and loose snow
    /// and what fell on it since, its loose held to the most.
    /// (Slice 4) The fallen snow's share is joined by the snow drifted, by
    /// the column's lee share `lee` (per mille; none where `s` is 0); a
    /// stack of its own keeps its own (a print does not drift).
    pub fn snow_of(&self, c: Option<&GridCell>, s: u16, lee: i16, most: i64) -> i64 {
        match c {
            Some(c) if c.fell > 0 => {
                let p = i64::from(c.packed) * VOX;
                let grown = (i64::from(self.fallen) - (i64::from(c.fell) - 1)).max(0) * i64::from(s) / 1000;
                p + (i64::from(c.loose) + grown).min((most - p).max(0))
            }
            _ => {
                let drift = if s > 0 { (i64::from(self.drifted) * i64::from(lee)).div_euclid(1000) } else { 0 };
                (i64::from(self.fallen) * i64::from(s) / 1000 + drift).clamp(0, most)
            }
        }
    }

    /// (Slice 4) Column (i, k)'s lee share for the octant the snow drifts
    /// toward (per mille), kept per chunk; 0 while nothing has drifted.
    pub fn lee_at(&mut self, w: &World<'_>, i: i32, k: i32) -> i16 {
        if self.drifted == 0 || !self.in_field(i, k) {
            return 0;
        }
        let (cx, cz, c) = (i.div_euclid(CHUNK), k.div_euclid(CHUNK), Self::col_of(i, k) as usize);
        if let Some(v) = self.lees.get(&(cx, cz)).map(|s| s[c])
            && v != NO_LEE
        {
            return v;
        }
        let v = self.lee_of(w, i, k);
        self.lees.entry((cx, cz)).or_insert_with(|| vec![NO_LEE; CELLS])[c] = v;
        v
    }

    /// (Slice 4) A column behind a wall (a top [`WALL_MM`] over its own,
    /// upwind, looked for from the next column out every [`LEE_STEP`] to
    /// [`LEE_COLS`]) takes [`LEE_PM`] of the drift right behind it, falling
    /// to nothing at [`LEE_COLS`]; open ground loses [`OPEN_PM`] of it.
    fn lee_of(&mut self, w: &World<'_>, i: i32, k: i32) -> i16 {
        let Some((t, _)) = self.top_at(w, i, k) else { return 0 };
        let (dx, dz) = OCTANTS[usize::from(self.drift_oct % 8)];
        let mut d = 1;
        while d <= LEE_COLS {
            if self.top_at(w, i - dx * d, k - dz * d).is_some_and(|(n, _)| n >= t + WALL_MM) {
                return i16::try_from(LEE_PM * (LEE_COLS + 1 - d) / LEE_COLS).unwrap_or(0);
            }
            d += LEE_STEP;
        }
        -(OPEN_PM as i16)
    }

    /// (Slice 4) The drift this step: while snow lies and the wind's
    /// strength is over `gale.drift_pm`, the snow drifted grows by
    /// `gale.drift_mm_min` a minute at a full wind (by the strength over
    /// the least), up to the snow fallen; when the wind has turned to
    /// another octant, the drifts wear away first ([`ERODE`] times as fast)
    /// and then build toward the new one.
    fn drift(&mut self, k: &Knobs) {
        if self.fallen == 0 || k.drift_fall <= 0 || i64::from(self.wind) <= k.drift_least {
            return;
        }
        let eff = (i64::from(self.wind) - k.drift_least) * 1000 / (1000 - k.drift_least).max(1);
        let oct = octant(self.wind_dir);
        if oct != self.drift_oct && self.drifted == 0 {
            (self.drift_oct, self.drift_rem) = (oct, 0);
            self.lees.clear();
        }
        if oct != self.drift_oct {
            let rem = i64::from(self.drift_rem) + ERODE * 1000 * k.drift_fall * PER_MM;
            self.drifted = u32::try_from((i64::from(self.drifted) - rem / FALL_PER).max(0)).unwrap_or(0);
            self.drift_rem = u32::try_from(rem % FALL_PER).unwrap_or(0);
        } else {
            let rem = i64::from(self.drift_rem) + eff * k.drift_fall * PER_MM;
            let was = self.drifted;
            self.drifted = u32::try_from((i64::from(self.drifted) + rem / FALL_PER).min(i64::from(self.fallen).max(i64::from(was)))).unwrap_or(u32::MAX);
            self.drift_rem = u32::try_from(rem % FALL_PER).unwrap_or(0);
        }
    }

    /// Column (i, k)'s snow now: its top (mm), the stack's key there, its
    /// snow (hundredths of a mm) and its packed voxels; None over nothing.
    fn snow_here(&mut self, w: &World<'_>, i: i32, k: i32, most: i64) -> Option<(i32, u32, i64, u16)> {
        let (t, _) = self.top_at(w, i, k)?;
        let s = self.share_at(w, i, k);
        let lee = self.lee_at(w, i, k);
        let (ck, kk) = (self.chunk_of(i, k), key(Self::col_of(i, k), t));
        let c = self.cell(ck, kk).copied();
        let snow = self.snow_of(c.as_ref(), s, lee, most);
        Some((t, kk, snow, c.filter(|c| c.fell > 0).map_or(0, |c| c.packed)))
    }

    /// Column (i, k)'s snow set: `packed` voxels and `loose` (hundredths of
    /// a mm) from now on (its stack's own from here: `fell`).
    fn stamp(&mut self, i: i32, k: i32, top: i32, mat: u8, packed: u16, loose: i64) {
        let ck = self.chunk_of(i, k);
        let fell = self.fallen.saturating_add(1);
        let c = self.chunks.entry(ck).or_default().entry(key(Self::col_of(i, k), top)).or_insert(GridCell {
            col: Self::col_of(i, k),
            floor: top,
            mat,
            kind: WATER,
            ..GridCell::default()
        });
        c.packed = packed;
        c.loose = u32::try_from(loose.max(0)).unwrap_or(u32::MAX);
        c.fell = fell;
        self.dirty.insert(ck);
    }

    /// The columns whose middles lie in the box round (x, z) (`r` mm each
    /// way), k then i: (i, k, the middle's offsets from (x, z)).
    fn columns_round(&self, x: i32, z: i32, r: i32) -> Vec<(i32, i32, i32, i32)> {
        let (i0, k0) = self.column(x - r, z - r);
        let (i1, k1) = self.column(x + r, z + r);
        let mut out = Vec::new();
        for k in k0.max(0)..=k1.min(self.d - 1) {
            for i in i0.max(0)..=i1.min(self.w - 1) {
                let (cx, cz) = (self.fx0 + i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + k * VOXEL_MM + VOXEL_MM / 2);
                out.push((i, k, cx - x, cz - z));
            }
        }
        out
    }

    #[allow(clippy::too_many_arguments)]
    fn press(&mut self, w: &World<'_>, at: [i32; 3], dir: [i32; 2], hl: i32, hw: i32, keep_pm: i32, most: i64) {
        for (i, k, rx, rz) in self.columns_round(at[0], at[2], hl + hw) {
            let u = (i64::from(rx) * i64::from(dir[0]) + i64::from(rz) * i64::from(dir[1])) / 1000;
            let v = (i64::from(rz) * i64::from(dir[0]) - i64::from(rx) * i64::from(dir[1])) / 1000;
            if u.abs() > i64::from(hl) || v.abs() > i64::from(hw) {
                continue;
            }
            let Some((t, _, snow, p)) = self.snow_here(w, i, k, most) else { continue };
            if snow <= 0 || (t - at[1]).abs() > PRESS_MM {
                continue;
            }
            let packed = i64::from(p) * VOX + (snow - i64::from(p) * VOX) * i64::from(keep_pm) / 1000;
            let np = ((packed + VOX / 2) / VOX).min(snow / VOX).max(i64::from(p));
            let mat = self.top_at(w, i, k).map_or(255, |(_, m)| m);
            self.stamp(i, k, t, mat, u16::try_from(np).unwrap_or(u16::MAX), (packed - np * VOX).max(0));
        }
    }

    /// What a blow or a fire takes from the snow round `at` within `r`
    /// (up to `units` at the middle, (r² − d²) / r² of it), the floors
    /// within `reach` of its height: the columns changed, with their tops
    /// and what each lost.
    fn take(&mut self, w: &World<'_>, at: [i32; 3], r: i32, units: i64, reach: i32, most: i64) -> Vec<(i32, i32, i32, i64)> {
        let r2 = i64::from(r) * i64::from(r);
        let mut out = Vec::new();
        if r <= 0 || units <= 0 {
            return out;
        }
        for (i, k, rx, rz) in self.columns_round(at[0], at[2], r) {
            let d2 = i64::from(rx) * i64::from(rx) + i64::from(rz) * i64::from(rz);
            if d2 >= r2 {
                continue;
            }
            let Some((t, _, snow, p)) = self.snow_here(w, i, k, most) else { continue };
            if snow <= 0 || (t - at[1]).abs() > reach {
                continue;
            }
            let lost = (units * (r2 - d2) / r2).min(snow);
            if lost <= 0 {
                continue;
            }
            let left = snow - lost;
            let np = i64::from(p).min(left / VOX);
            let mat = self.top_at(w, i, k).map_or(255, |(_, m)| m);
            self.stamp(i, k, t, mat, u16::try_from(np).unwrap_or(u16::MAX), left - np * VOX);
            out.push((i, k, t, lost));
        }
        out
    }

    fn dig(&mut self, w: &World<'_>, at: [i32; 3], r: i32, dir: [i32; 2], bite: i32, most: i64) {
        let thrown: i64 = self.take(w, at, r, i64::from(bite), PRESS_MM, most).iter().map(|t| t.3).sum();
        if thrown <= 0 {
            return;
        }
        // (it lands as loose snow round a point 1.5 r on along `dir`, within
        // r / 2 of it, shared out: the first column takes what is over)
        let (tx, tz) = (at[0] + dir[0] * r * 3 / 2000, at[2] + dir[1] * r * 3 / 2000);
        let h = (r / 2).max(VOXEL_MM);
        let mut lands = Vec::new();
        for (i, k, rx, rz) in self.columns_round(tx, tz, h) {
            if i64::from(rx) * i64::from(rx) + i64::from(rz) * i64::from(rz) >= i64::from(h) * i64::from(h) {
                continue;
            }
            if let Some((t, _)) = self.top_at(w, i, k)
                && (t - at[1]).abs() <= PRESS_MM
                && self.share_at(w, i, k) > 0
            {
                lands.push((i, k));
            }
        }
        if lands.is_empty() {
            return;
        }
        let count = lands.len() as i64;
        let each = thrown / count;
        for (n, (i, k)) in lands.into_iter().enumerate() {
            let add = if n == 0 { thrown - each * (count - 1) } else { each };
            let Some((t, _, snow, p)) = self.snow_here(w, i, k, most) else { continue };
            let mat = self.top_at(w, i, k).map_or(255, |(_, m)| m);
            self.stamp(i, k, t, mat, p, snow - i64::from(p) * VOX + add);
        }
    }

    /// (Fix-ups: blood on snow) Column (i, k)'s snow stained by `n` of a
    /// liquid of `kind` landed at height y (mm: on its snow, or for a
    /// spill, at the feet: `spill`), and the four columns round it by a
    /// quarter of what it gained (its amount over 4, before and after), where snow lies on a floor at most
    /// [`STAIN_OVER_MM`] under y and not over [`FEET_MM`] above it. A
    /// stain's amount is at most 15; a mix takes the higher kind; `bled`
    /// marks the snow fallen then.
    #[allow(clippy::too_many_arguments)]
    fn stain(&mut self, w: &World<'_>, i: i32, k: i32, y: i32, kind: u8, n: u8, most: i64, spill: bool) {
        let mut m = n;
        for (q, (di, dk)) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)].into_iter().enumerate() {
            let Some((t, kk, snow, _)) = self.snow_here(w, i + di, k + dk, most) else {
                if q == 0 {
                    return;
                }
                continue;
            };
            if snow < VOX / 2 || t > y + FEET_MM || (!spill && y - t > STAIN_OVER_MM) || (spill && (t - y).abs() > PRESS_MM) {
                if q == 0 {
                    return;
                }
                continue;
            }
            let mat = self.top_at(w, i + di, k + dk).map_or(255, |(_, m)| m);
            let ck = self.chunk_of(i + di, k + dk);
            let bled = self.fallen.saturating_add(1);
            let c = self.chunks.entry(ck).or_default().entry(kk).or_insert(GridCell {
                col: Self::col_of(i + di, k + dk),
                floor: t,
                mat,
                kind: WATER,
                ..GridCell::default()
            });
            let buried = c.stain > 0 && bled.saturating_sub(c.bled) > STAIN_BURIED;
            let (was_kind, was_n) = if buried { (0, 0) } else { (c.stain >> 4, c.stain & 15) };
            let now_n = (was_n + m).min(15);
            c.stain = (was_kind.max(kind) << 4) | now_n;
            c.bled = bled;
            self.dirty.insert(ck);
            if q == 0 {
                // (the four round take a quarter of what the middle gained: it soaks out)
                m = now_n / 4 - was_n / 4;
                if m == 0 {
                    return;
                }
            }
        }
    }

    fn melt(&mut self, w: &World<'_>, at: [i32; 3], r: i32, units: i32, water_pm: i32, most: i64) {
        for (i, k, t, lost) in self.take(w, at, r, i64::from(units), MELT_MM, most) {
            self.add(w, i, k, t, lost * i64::from(water_pm) / 1000);
        }
    }

    /// (Slice 2) The highest top over column (i, k)'s middle, straight
    /// from the place's blocks (no chunk's spans made), with its material.
    fn column_top(&self, w: &World<'_>, i: i32, k: i32) -> Option<(i32, i32)> {
        let half = VOXEL_MM / 2;
        let (x, z) = (self.fx0 + i * VOXEL_MM + half, self.fz0 + k * VOXEL_MM + half);
        let mut ids = Vec::new();
        w.b.near_ids(x - 1, z - 1, x + 1, z + 1, |id| ids.push(id));
        ids.sort_unstable();
        ids.dedup();
        let mut best: Option<(i32, i32)> = None;
        for id in ids {
            if w.b.mech_of.get(id as usize).copied().flatten().is_some() {
                continue;
            }
            let Some(bx) = crate::matter::box_of(w.b, w.ch, id) else { continue };
            let m = w.b.block(id).map_or(0, |kk| kk[6]);
            let (a0, a1) = (ceil_div(bx[0] - self.fx0 - half, VOXEL_MM), ceil_div(bx[3] - self.fx0 - half, VOXEL_MM) - 1);
            let (c0, c1) = (ceil_div(bx[2] - self.fz0 - half, VOXEL_MM), ceil_div(bx[5] - self.fz0 - half, VOXEL_MM) - 1);
            if i < a0 || i > a1 || k < c0 || k > c1 {
                continue;
            }
            if best.is_none_or(|(t, bm)| bx[4] > t || (bx[4] == t && m < bm)) {
                best = Some((bx[4], m));
            }
        }
        best
    }

    /// (Slice 2) The hollows: the field cut into squares of `n` chunks a
    /// side; in each, of [`HOLLOW_TRIES`] columns picked by the grid's mix
    /// (the same on both sides), the one whose highest top is lowest (the
    /// first of equals), leaving out grates, basins and water's own
    /// material. Rain falls on the whole square; what reaches the ground
    /// runs to its low places: the grid adds it at the hollow and lets the
    /// water find its way from there.
    fn hollows_of(&self, w: &World<'_>, n: i32) -> Vec<Hollow> {
        let side = n * CHUNK;
        let (rw, rd) = (ceil_div(self.w, side), ceil_div(self.d, side));
        let mut out = Vec::new();
        for rz in 0..rd {
            for rx in 0..rw {
                let mut best: Option<Hollow> = None;
                for t in 0..HOLLOW_TRIES {
                    let h = mix(mix(mix(0x005e_ed0d, rx as u32), rz as u32), t);
                    let (i, k) = (rx * side + (h % side as u32) as i32, rz * side + (mix(h, 0x9e37) % side as u32) as i32);
                    if !self.in_field(i, k) || self.in_grate(i, k) {
                        continue;
                    }
                    let (x, z) = (self.fx0 + i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + k * VOXEL_MM + VOXEL_MM / 2);
                    if w.b.plan.basins.iter().any(|bs| x >= bs.at[0] && x < bs.at[2] && z >= bs.at[1] && z < bs.at[3]) {
                        continue;
                    }
                    let Some((top, m)) = self.column_top(w, i, k) else { continue };
                    if w.b.plan.materials.get(m as usize).is_some_and(|mm| mm.pattern == "water") {
                        continue;
                    }
                    if best.is_none_or(|b| top < b.top) {
                        best = Some(Hollow { i, k, top, pool: false });
                    }
                }
                out.extend(best.map(|h| self.caught(w, h)));
            }
        }
        out
    }

    /// (Fix 9, 2026-12-09) A hollow in a `catch`'s footprint (the plan's:
    /// a stepped floor) gives its rain at the catch's point instead, its
    /// lowest, as part of one pool (`rain.pool_l`, not a puddle's
    /// `rain.puddle_l`).
    fn caught(&self, w: &World<'_>, h: Hollow) -> Hollow {
        let (x, z) = (self.fx0 + h.i * VOXEL_MM + VOXEL_MM / 2, self.fz0 + h.k * VOXEL_MM + VOXEL_MM / 2);
        let Some(c) = w.b.plan.catches.iter().find(|c| x >= c.at[0] && x < c.at[2] && z >= c.at[1] && z < c.at[3]) else {
            return h;
        };
        let (i, k) = ((c.to[0] - self.fx0).div_euclid(VOXEL_MM), (c.to[1] - self.fz0).div_euclid(VOXEL_MM));
        match self.in_field(i, k).then(|| self.column_top(w, i, k)).flatten() {
            Some((top, _)) => Hollow { i, k, top, pool: true },
            None => h,
        }
    }

    /// (Slice 2) The rain this step: each hollow, every [`FEED_S`] seconds
    /// (at the steps where its number × [`FEED_SKEW`] and the step sum to a
    /// multiple of [`SETTLE`] × [`FEED_S`]), while the water held in its
    /// chunk and the eight round it is under its puddle (`rain.puddle_l` ×
    /// the strength's share), takes [`FEED_S`] seconds of
    /// `rain.hollow_l_min` × the share (at most what the puddle lacks) on
    /// its column. A puddle filled rests (and sleeps); what seeps away is
    /// made up now and then.
    fn rain_on(&mut self, w: &World<'_>, s: u64, k: &Knobs) {
        if self.rain == 0 || k.hollow_ml_min <= 0 || k.puddle_ml <= 0 {
            return;
        }
        if self.hollows.as_ref().is_none_or(|(n, _)| *n != k.hollow_chunks) {
            self.hollows = Some((k.hollow_chunks, self.hollows_of(w, k.hollow_chunks)));
        }
        // (a litre is 250 000 units; a second is a sixtieth of the minute)
        let units = i64::from(self.rain) * k.hollow_ml_min * 250 * FEED_S as i64 / 60_000;
        let puddle = i64::from(self.rain) * k.puddle_ml * 250 / 1000;
        let pool = i64::from(self.rain) * k.pool_ml * 250 / 1000;
        if units <= 0 {
            return;
        }
        let due: Vec<Hollow> = self.hollows.as_ref().map_or(Vec::new(), |(_, hs)| {
            hs.iter().enumerate().filter(|(n, _)| (s + *n as u64 * FEED_SKEW).is_multiple_of(SETTLE * FEED_S)).map(|(_, h)| *h).collect()
        });
        for h in due {
            let (cx, cz) = (h.i / CHUNK, h.k / CHUNK);
            // (what its own chunk and the eight round it hold)
            let mut held: i64 = 0;
            for dz in -1..=1 {
                for dx in -1..=1 {
                    if cx + dx < 0 || cx + dx >= self.cw || cz + dz < 0 {
                        continue;
                    }
                    if let Some(c) = self.chunks.get(&(((cz + dz) * self.cw + cx + dx) as u32)) {
                        held += c.values().map(|c| i64::from(c.water)).sum::<i64>();
                    }
                }
            }
            let full = if h.pool { pool } else { puddle }; // (fix 9: a catch's pool)
            if held >= full {
                continue;
            }
            self.add(w, h.i, h.k, h.top, units.min(full - held));
        }
    }

    /// A chunk's settling, once a second ([`SETTLE`]): what soaks into its
    /// floors (a minute's rate spread over the seconds), then each film
    /// thinner than `water.dry_um` gone (dried). A chunk that changed is
    /// stepped again; one whose stacks no longer move sleeps between.
    fn settle(&mut self, w: &World<'_>, s: u64, k: &Knobs, soak_of: &[i64]) {
        let mut due: Vec<u32> = self.chunks.keys().copied().filter(|ck| (s + u64::from(*ck)) % SETTLE == 0).collect();
        due.sort_unstable();
        let si = s as i64;
        let wash = k.wash * i64::from(self.rain) / 1000;
        for ck in due {
            let n = ((s + u64::from(ck)) / SETTLE) as i64;
            let per = |rate: i64, n: i64| (rate * n * SETTLE as i64 * STEP_MS as i64).div_euclid(60_000);
            let mut changed = false;
            let mut woken: Vec<u16> = Vec::new();
            // (slice 7) the rain on the stained stacks open to the sky (no
            // block over their floor in their column): it thins them and
            // washes them on toward the hollows and the grates
            let mut open: FxSet<u32> = FxSet::default();
            let washed = (per(wash, n) - per(wash, n - 1)).max(0);
            if washed > 0 {
                let stained: Vec<(u16, i32)> = self.chunks.get(&ck).map_or_else(Vec::new, |c| c.values().filter(|c| c.dye > 0).map(|c| (c.col, c.floor)).collect());
                for (col, f) in stained {
                    let (i, kz) = self.ik(ck, col);
                    if self.col_spans(w, i, kz).iter().all(|sp| sp[1] <= f) {
                        open.insert(key(col, f));
                    }
                }
            }
            let Some(chunk) = self.chunks.get_mut(&ck) else { continue };
            for (kk, c) in chunk.iter_mut() {
                if c.water == 0 {
                    continue;
                }
                let was = c.water;
                if open.contains(kk) {
                    c.water = u32::try_from(i64::from(c.water) + washed).unwrap_or(u32::MAX);
                    self.poured += washed;
                    woken.push(c.col);
                    changed = true;
                }
                let wet = c.water;
                let rate = soak_of.get(usize::from(c.mat)).copied().unwrap_or(0);
                if rate > 0 {
                    let a = (per(rate, n) - per(rate, n - 1)).min(i64::from(c.water));
                    if a > 0 {
                        c.water -= a as u32;
                        self.soaked += a;
                        changed = true;
                    }
                }
                // (slice 2) what seeps away on any floor
                if k.seep > 0 {
                    let a = (per(k.seep, n) - per(k.seep, n - 1)).min(i64::from(c.water));
                    if a > 0 {
                        c.water -= a as u32;
                        self.dried += a;
                        changed = true;
                    }
                }
                // (slice 7) what soaked and seeped took its share of the dye
                if c.dye > 0 && c.water < wet {
                    c.dye = u32::try_from(u64::from(c.dye) * u64::from(c.water) / u64::from(wet)).unwrap_or(0);
                }
                if c.water > 0 && i64::from(c.water) < dry_of(c, k) {
                    self.dried += i64::from(c.water);
                    c.water = 0;
                    c.dye = 0;
                    changed = true;
                }
                if c.dye == 0 && c.kind != WATER {
                    c.kind = WATER;
                    changed = true;
                }
                // (slice 2: a stack only thinned does not wake its
                // neighbours (its top fell no more than theirs did); one
                // dried away does)
                if c.water != was && c.water == 0 {
                    woken.push(c.col);
                }
            }
            chunk.retain(|_, c| c.water > 0 || c.flow != [0; 4] || c.packed > 0 || c.loose > 0 || c.ice > 0 || c.fell > 0 || c.stain > 0);
            let empty = chunk.is_empty();
            for col in woken {
                let (i, kz) = self.ik(ck, col);
                self.wake(i, kz, si);
            }
            if changed {
                self.active.insert(ck);
                self.dirty.insert(ck);
                if empty {
                    self.chunks.remove(&ck);
                    self.marks.remove(&ck);
                }
            }
        }
    }

    /// One step.
    pub fn step(&mut self, w: &World<'_>, k: &Knobs) {
        let s = self.step + 1;
        // the changes made at this step
        let due: Vec<Change> = self.pending.iter().filter(|(at, _)| *at <= s).map(|(_, c)| *c).collect();
        self.pending.retain(|(at, _)| *at > s);
        for c in due {
            self.apply(w, c, k);
        }
        // (slice 2) the rain gathered into the hollows
        self.rain_on(w, s, k);
        // (slice 3) the snow falls: `snow.fall_mm_min` a minute at full
        // strength, until the most that lies (twice `snow.most_mm`: a
        // sheltered column's share still grows)
        if self.snow > 0 && k.snow_fall > 0 {
            let rem = i64::from(self.fall_rem) + i64::from(self.snow) * k.snow_fall * PER_MM;
            let fallen = (i64::from(self.fallen) + rem / FALL_PER).min((k.snow_most * 2).max(i64::from(self.fallen)));
            self.fallen = u32::try_from(fallen).unwrap_or(u32::MAX);
            self.fall_rem = u32::try_from(rem % FALL_PER).unwrap_or(0);
        }
        // (slice 4) the wind drifts the snow lying
        self.drift(k);
        self.step = s;
        if self.chunks.is_empty() {
            self.active.clear();
            return;
        }
        let si = s as i64;
        // the soak rates, by material
        let soak_of: Vec<i64> = w
            .b
            .plan
            .materials
            .iter()
            .map(|m| match m.pattern.as_str() {
                "grass" => k.soak_grass,
                "earth" => k.soak_earth,
                _ => 0,
            })
            .collect();
        self.settle(w, s, k, &soak_of);
        if self.knobs_at != Some(*k) {
            self.knobs_at = Some(*k);
            self.wake_all = true;
        }
        let all = std::mem::replace(&mut self.wake_all, false);
        // the chunks stepped: those that moved, and those beside them
        let mut todo: Vec<u32> = Vec::new();
        for &ck in &self.active {
            let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
            for (dx, dz) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)] {
                let (nx, nz) = (cx + dx, cz + dz);
                if nx < 0 || nz < 0 || nx >= self.cw {
                    continue;
                }
                let n = (nz * self.cw + nx) as u32;
                if self.chunks.contains_key(&n) {
                    todo.push(n);
                }
            }
        }
        todo.sort_unstable();
        todo.dedup();
        // A step reads the four cardinal neighbours of each existing
        // stack. Newly filled cells only start flowing next step, so only
        // a stack on an edge can need the floor across that edge.
        let dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)];
        for &ck in &todo {
            let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
            self.spans_for(w, cx * CHUNK, cz * CHUNK);
            for (dx, dz) in dirs {
                let neighbour = (cx + dx, cz + dz);
                if !self.spans.contains_key(&neighbour) && self.chunks[&ck].values().any(|c| {
                    let col = i32::from(c.col);
                    !(0..CHUNK).contains(&(col % CHUNK + dx)) || !(0..CHUNK).contains(&(col / CHUNK + dz))
                }) {
                    self.spans_for(w, neighbour.0 * CHUNK, neighbour.1 * CHUNK);
                }
            }
        }
        // pass 1: each stack's outflows, from the tops as they were
        struct Out {
            ck: u32,
            key: u32,
            flow: [i32; 4],
            to: [Target; 4],
            /// (a grate: the water it had, gone)
            drain: Option<u32>,
            /// (slice 7) the dye carried each way, and its kind
            dye: [i32; 4],
            kind: u8,
        }
        let mut outs: Vec<Out> = Vec::new();
        for &ck in &todo {
            let near_grate = self.chunk_meets(ck, self.grates.iter().copied());
            let near_basin = self.chunk_meets(ck, w.b.plan.basins.iter().map(|b| b.at));
            // (a stack at rest whose water and whose neighbours' did not
            // change last step would find no outflow again: asleep; not
            // by a basin, whose level moves)
            let may_sleep = !all && !near_basin;
            let marks = self.marks.get(&ck);
            let own = &self.chunks[&ck];
            let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
            let own_spans = &self.spans[&(cx, cz)];
            for (&kk, c) in own {
                if c.flow == [0; 4] && (c.water == 0 || (may_sleep && marks.is_none_or(|m| m[usize::from(c.col)] < si - 1))) {
                    continue;
                }
                let (i, kz) = self.ik(ck, c.col);
                let mut o = Out { ck, key: kk, flow: [0; 4], to: [Target::None; 4], drain: None, dye: [0; 4], kind: c.kind };
                if near_grate && self.in_grate(i, kz) {
                    o.drain = Some(c.water);
                    o.dye[0] = c.dye as i32;
                    outs.push(o);
                    continue;
                }
                let water = i64::from(c.water);
                // (a film too thin to run, at rest: nothing to do; slice 7:
                // the film and the push by the liquid's kind and share)
                let (film, gain) = (film_of(c, k), gain_of(c, k));
                if water < film && c.flow == [0; 4] {
                    continue;
                }
                let top = top_of(c.floor, Some(c));
                if water >= film {
                    let top_mm = i32::try_from(ceil_div64(top, PER_MM)).unwrap_or(i32::MAX);
                    let rest = c.flow == [0; 4];
                    for (d, (dx, dz)) in dirs.iter().enumerate() {
                        let (ni, nk) = (i + dx, kz + dz);
                        let inside = ni.div_euclid(CHUNK) == cx && nk.div_euclid(CHUNK) == cz;
                        let found = {
                            let spans = if inside { own_spans.col((nk.rem_euclid(CHUNK) * CHUNK + ni.rem_euclid(CHUNK)) as usize) } else { self.spans_ro(ni, nk) };
                            match floor_below(spans, top_mm) {
                                Some((nf, _)) => Some((nf, solid_at(spans, c.floor.max(nf) + 1))),
                                // (a step up past its top: stopped; nothing
                                // under it at all: gone)
                                None if spans.iter().any(|s| s[0] < top_mm) => Some((0, true)),
                                None => None,
                            }
                        };
                        let (to, top_n) = {
                            match found {
                                None => (Target::Gone, i64::MIN / 4),
                                Some((_, true)) => (Target::None, 0),
                                Some((nf, false)) => {
                                    if !self.in_field(ni, nk) {
                                        (Target::Gone, i64::from(nf) * PER_MM)
                                    } else if let Some(l) = if near_basin { self.held(w, ni, nk) } else { None }.filter(|l| nf < *l) {
                                        (Target::Gone, i64::from(l) * PER_MM)
                                    } else {
                                        let (nck, nkey) = (self.chunk_of(ni, nk), key(Self::col_of(ni, nk), nf));
                                        let n = if inside { own.get(&nkey) } else { self.cell(nck, nkey) };
                                        (Target::Cell(nck, nkey), top_of(nf, n))
                                    }
                                }
                            }
                        };
                        if to == Target::None {
                            continue;
                        }
                        // (a stack at rest runs only to a top lower by
                        // more than `still`: a pool at rest sleeps)
                        let diff = (top - top_n - if rest { k.still } else { 0 }).min(i64::from(i32::MAX));
                        let f = (i64::from(c.flow[d]) * k.keep_pm).div_euclid(1000) + (diff * gain).div_euclid(1000);
                        o.flow[d] = f.clamp(0, i64::from(i32::MAX)) as i32;
                        o.to[d] = to;
                    }
                    let sum: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                    if sum > water {
                        for f in &mut o.flow {
                            *f = (i64::from(*f) * water / sum) as i32;
                        }
                    }
                    // (slice 7) the dye goes with the water, by its share:
                    // what stays is the share of what stays (so a stack
                    // never holds more dye than water), the rest each way
                    // by its flow
                    let dye = i64::from(c.dye);
                    if dye > 0 {
                        let out: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                        let gone = dye - dye * (water - out) / water;
                        let mut given = 0i64;
                        for d in 0..4 {
                            let x = i64::from(o.flow[d]) * dye / water;
                            o.dye[d] = x as i32;
                            given += x;
                        }
                        // (what is over, a unit or so, to the ways with room:
                        // no way carries more dye than water)
                        let mut over = gone - given;
                        for d in 0..4 {
                            let give = (i64::from(o.flow[d]) - i64::from(o.dye[d])).min(over).max(0);
                            o.dye[d] += give as i32;
                            over -= give;
                        }
                    }
                }
                outs.push(o);
            }
        }
        // pass 2: the water moves
        let mut moved: FxSet<u32> = FxSet::default();
        let mut empties: Vec<(u32, u32)> = Vec::new();
        for o in &outs {
            let chunk = self.chunks.get_mut(&o.ck).unwrap();
            let c = chunk.get_mut(&o.key).unwrap();
            let before = (c.water, c.flow);
            if let Some(had) = o.drain {
                self.drained += i64::from(had);
                c.water -= had;
                c.dye = c.dye.saturating_sub(o.dye[0] as u32);
                c.flow = [0; 4];
            } else {
                let out: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                c.water = (i64::from(c.water) - out) as u32;
                let out_dye: i64 = o.dye.iter().map(|&f| i64::from(f)).sum();
                c.dye = (i64::from(c.dye) - out_dye) as u32;
                c.flow = o.flow;
            }
            let (col, wet) = (c.col, before.0 != c.water);
            if before != (c.water, c.flow) || c.flow != [0; 4] {
                moved.insert(o.ck);
            }
            if c.water == 0 && c.flow == [0; 4] {
                empties.push((o.ck, o.key));
            }
            if wet {
                let (i, kz) = self.ik(o.ck, col);
                self.wake(i, kz, si);
            }
            for d in 0..4 {
                let f = i64::from(o.flow[d]);
                if f == 0 || o.drain.is_some() {
                    continue;
                }
                match o.to[d] {
                    Target::None => {}
                    Target::Gone => self.drained += f,
                    Target::Cell(nck, nkey) => {
                        let (ni, nk) = self.ik(nck, key_col(nkey));
                        let nf = key_floor(nkey);
                        let m = floor_below(self.spans_ro(ni, nk), nf).map_or(255, |(_, m)| u8::try_from(m).unwrap_or(255));
                        let n = self.chunks.entry(nck).or_default().entry(nkey).or_insert(GridCell {
                            col: key_col(nkey),
                            floor: nf,
                            mat: m,
                            kind: WATER,
                            ..GridCell::default()
                        });
                        n.water = u32::try_from(i64::from(n.water) + f).unwrap_or(u32::MAX);
                        // (slice 7) the dye with it; the mix named by the higher kind
                        if o.dye[d] > 0 {
                            n.dye = n.dye.saturating_add(o.dye[d] as u32);
                            n.kind = n.kind.max(o.kind);
                        }
                        self.wake(ni, nk, si);
                        moved.insert(nck);
                    }
                }
            }
        }
        // (slice 7) a stack whose dye all ran off is water again
        for o in &outs {
            if o.kind != WATER
                && let Some(c) = self.chunks.get_mut(&o.ck).and_then(|ch| ch.get_mut(&o.key))
                && c.dye == 0
            {
                c.kind = WATER;
            }
        }
        // the empty stacks go (each was stepped, so its chunk moved)
        for (ck, kk) in empties {
            let Some(chunk) = self.chunks.get_mut(&ck) else { continue };
            if chunk.get(&kk).is_some_and(|c| c.water == 0 && c.flow == [0; 4] && c.packed == 0 && c.loose == 0 && c.ice == 0 && c.fell == 0 && c.stain == 0) {
                chunk.remove(&kk);
            }
            if chunk.is_empty() {
                self.chunks.remove(&ck);
                self.marks.remove(&ck);
            }
        }
        for ck in &moved {
            self.dirty.insert(*ck);
        }
        self.active = moved;
        // (slice 7) the oil aflame
        self.burn(w, s, k);
    }

    /// The order-free sum of every stack (the pages' check).
    pub fn hash(&self) -> u32 {
        let mut sum = 0u32;
        for (&ck, chunk) in &self.chunks {
            for c in chunk.values() {
                let mut h = 0x811c_9dc5u32;
                for v in [ck, u32::from(c.col), c.floor as u32, u32::from(c.mat), u32::from(c.packed), c.loose, u32::from(c.ice), c.water, u32::from(c.kind), u32::from(c.tint), c.flow[0] as u32, c.flow[1] as u32, c.flow[2] as u32, c.flow[3] as u32, c.fell] {
                    h = mix(h, v);
                }
                // (slice 7) and the dye, where there is any
                if c.dye > 0 {
                    h = mix(h, c.dye);
                }
                // (fix-ups) and the stain on its snow, where there is one
                if c.stain > 0 {
                    h = mix(mix(h, u32::from(c.stain)), c.bled);
                }
                sum = sum.wrapping_add(h);
            }
        }
        // (slice 3) and the snow fallen
        let sum = sum.wrapping_add(mix(mix(mix(0x5e0f, self.fallen), self.fall_rem), u32::from(self.snow)));
        // (slice 4) and the wind and the drift
        let sum = sum.wrapping_add(mix(mix(mix(mix(mix(mix(0x3a1d, u32::from(self.wind)), u32::from(self.wind_dir)), u32::from(self.gust)), self.drifted), self.drift_rem), u32::from(self.drift_oct)));
        // (slice 5) and the fog, while there is any
        if self.fog > 0 {
            sum.wrapping_add(mix(0xf06, u32::from(self.fog)))
        } else {
            sum
        }
    }

    /// The `grid` frame: everything, for a page that has nothing (or
    /// asked again): `grid`, `at <epoch> <step>`, a `c` line a stack
    /// (chunk, column, floor, mat, packed, loose, ice, water, kind, tint,
    /// the four outflows, fell, slice 7: dye), then the changes still to
    /// come (`gridc` lines).
    pub fn frame(&self) -> String {
        let mut out = format!(
            "grid\nat {} {} {} {} {} {} {} {} {} {} {} {} {}\n",
            self.epoch, self.step, self.rain, self.snow, self.fallen, self.fall_rem, self.wind, self.wind_dir, self.gust, self.drifted, self.drift_rem, self.drift_oct, self.fog
        );
        let mut cks: Vec<&u32> = self.chunks.keys().collect();
        cks.sort_unstable();
        for ck in cks {
            let mut cells: Vec<&GridCell> = self.chunks[ck].values().collect();
            cells.sort_unstable_by_key(|c| key(c.col, c.floor));
            for c in cells {
                out.push_str(&format!(
                    "c {ck} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {} {}\n",
                    c.col, c.floor, c.mat, c.packed, c.loose, c.ice, c.water, c.kind, c.tint, c.flow[0], c.flow[1], c.flow[2], c.flow[3], c.fell, c.dye, c.stain, c.bled
                ));
            }
        }
        for (s, c) in &self.pending {
            out.push_str(&c.line(*s));
            out.push('\n');
        }
        out
    }

    /// The stack a body with feet at (x, y, z) mm stands in: its top and
    /// floor (mm), on the highest floor under its feet (within
    /// [`FEET_MM`] over them); None where there is no liquid.
    pub fn water_at(&mut self, w: &World<'_>, x: i32, y: i32, z: i32) -> Option<(i32, i32)> {
        let (i, k) = self.column(x, z);
        if !self.in_field(i, k) {
            return None;
        }
        let (f, _) = floor_below(self.col_spans(w, i, k), y + FEET_MM)?;
        let c = self.cell(self.chunk_of(i, k), key(Self::col_of(i, k), f))?;
        (c.water > 0).then(|| (i32::try_from(ceil_div64(top_of(f, Some(c)), PER_MM)).unwrap_or(i32::MAX), f))
    }

    /// (Rules as data, slice 4) The snow at a body's feet at (x, y, z) mm,
    /// as grid.js's `snowAt`: its depth and its packed part (hundredths of
    /// a mm) on its column's top, if that top is under its feet (within
    /// [`FEET_MM`] over them); None where none lies.
    pub fn snow_at(&mut self, w: &World<'_>, x: i32, y: i32, z: i32, most: i64) -> Option<(i64, i64)> {
        if self.fallen == 0 && self.chunks.is_empty() {
            return None;
        }
        let (i, k) = self.column(x, z);
        let (t, _) = self.top_at(w, i, k)?;
        if t > y + FEET_MM {
            return None;
        }
        let s = self.share_at(w, i, k);
        let c = self.cell(self.chunk_of(i, k), key(Self::col_of(i, k), t)).copied();
        let lee = self.lee_at(w, i, k);
        let d = self.snow_of(c.as_ref(), s, lee, most);
        if d <= 0 {
            return None;
        }
        let packed = match c {
            Some(c) if c.fell > 0 => d.min(i64::from(c.packed) * VOX),
            _ => 0,
        };
        Some((d, packed))
    }

    /// The stacks as rows (a chunk each), to save.
    fn rows(&self, cks: &FxSet<u32>) -> Vec<(u32, Option<GridChunk>)> {
        let mut out: Vec<(u32, Option<GridChunk>)> = cks
            .iter()
            .map(|ck| {
                let row = self.chunks.get(ck).map(|c| {
                    let mut cells: Vec<GridCell> = c.values().copied().collect();
                    cells.sort_unstable_by_key(|c| key(c.col, c.floor));
                    GridChunk { cells }
                });
                (*ck, row)
            })
            .collect();
        out.sort_unstable_by_key(|r| r.0);
        out
    }

    /// The grid as `r` keeps it.
    pub fn load(b: &Built, r: &ArenaRead<'_>) -> fold3::Result<Grid> {
        let mut g = Grid::new(b);
        let clock = r.grid_clock.get(&0)?.unwrap_or_default();
        g.step = clock.step;
        g.epoch = clock.epoch;
        g.rain = clock.rain.min(1000);
        (g.snow, g.fallen, g.fall_rem) = (clock.snow.min(1000), clock.fallen, clock.fall_rem);
        (g.wind, g.wind_dir, g.gust) = (clock.wind.min(1000), clock.wind_dir % 360, clock.gust.min(1000));
        (g.drifted, g.drift_rem, g.drift_oct) = (clock.drifted, clock.drift_rem, clock.drift_oct % 8);
        g.fog = clock.fog.min(1000);
        for row in r.grid_cells.iter() {
            let (ck, chunk) = row?;
            let cells: FxMap<u32, GridCell> = chunk.cells.into_iter().map(|c| (key(c.col, c.floor), c)).collect();
            if cells.values().any(|c| c.tint > 0) {
                g.burning.insert(ck);
            }
            if !cells.is_empty() {
                g.chunks.insert(ck, cells);
                g.active.insert(ck);
            }
        }
        Ok(g)
    }
}

fn ceil_div64(a: i64, b: i64) -> i64 {
    -((-a).div_euclid(b))
}

/// The grid's mixing step (grid.js's `mix`).
pub fn mix(h: u32, v: u32) -> u32 {
    let mut x = h ^ v.wrapping_mul(0x9e37_79b1);
    x = (x ^ (x >> 15)).wrapping_mul(0x85eb_ca6b);
    x ^ (x >> 13)
}

/// `R`: the grid cleared, its epoch moved on (a grid in memory starts
/// again from the empty store); (weather, slice 9) with the new run's
/// weather in its clock when one was drawn (`weather::new_run`: one write
/// of the clock, as a transaction does not read its own writes).
pub fn clear(tx: &mut ArenaWrite<'_>, run: Option<&crate::schema::RunWeather>) -> fold3::Result<()> {
    let mut clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
    if let Some(w) = run {
        (clock.rain, clock.snow, clock.fog) = (w.rain.min(1000), w.snow.min(1000), w.fog.min(1000));
        (clock.wind, clock.wind_dir, clock.gust) = (w.wind.min(1000), w.wind_dir % 360, w.gust.min(1000));
    }
    tx.grid_cells.clear()?;
    tx.grid_clock.upsert(0, GridClock { step: clock.step, epoch: clock.epoch.wrapping_add(1), fallen: 0, fall_rem: 0, drifted: 0, drift_rem: 0, ..clock })
}

/// One arena's grid in memory, and what its pages are sent.
pub struct Host {
    pub grid: Grid,
    last_ms: Option<u64>,
    /// the place's changes the floors were worked out from (a signature)
    sig: Option<u64>,
    /// (Shellshock lag) the changes the floors were worked out from, to
    /// forget only the floors round the blocks that changed since
    seen_ch: Option<crate::matter::Changes>,
    /// moved on when the grid is loaded again (`R`): every page is sent all
    pub generation: u64,
    /// the changes made, numbered, for the pages (`gridc` lines)
    pub seq: u64,
    pub changes: VecDeque<(u64, String)>,
    /// the sums at every [`HASH_EVERY`]th step, for the pages
    pub hashes: VecDeque<(u64, u32)>,
    since_save: u64,
    /// (slice 3) the snow fallen when last saved (a fill is saved too)
    saved_fallen: u32,
    /// (slice 7) each body's blood left when last looked at (µl) and what
    /// was over of a unit; each block's oil when last looked at (ml; None:
    /// not looked at yet); each retching body's last wave; whether flames
    /// were last published
    bled: HashMap<crate::schema::BodyId, (u64, u64)>,
    oiled: Option<HashMap<u32, i32>>,
    waves: HashMap<crate::schema::BodyId, u64>,
    flaming: bool,
}

type Entry = (Weak<Db<Arena>>, Arc<Mutex<Host>>);
static HOSTS: OnceLock<Mutex<Vec<Entry>>> = OnceLock::new();

fn same(w: &Weak<Db<Arena>>, db: &Db<Arena>) -> bool {
    w.strong_count() > 0 && std::ptr::eq(w.as_ptr(), db)
}

/// The host of `db`'s grid, if one is kept in memory.
pub fn host_of(db: &Db<Arena>) -> Option<Arc<Mutex<Host>>> {
    let all = HOSTS.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.iter().find(|(w, _)| same(w, db)).map(|(_, h)| h.clone())
}

/// The host of `db`'s grid: loaded from the store the first time.
pub fn host(db: &Arc<Db<Arena>>) -> Result<Arc<Mutex<Host>>, String> {
    let mut all = HOSTS.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|(w, _)| w.strong_count() > 0);
    if let Some((_, h)) = all.iter().find(|(w, _)| same(w, db)) {
        return Ok(h.clone());
    }
    let b = crate::place::get();
    let grid = db.read(|r| Grid::load(b, r)).map_err(|e| format!("could not read the grid: {e}"))?;
    let h = Arc::new(Mutex::new(Host {
        grid,
        last_ms: None,
        sig: None,
        seen_ch: None,
        generation: 1,
        seq: 0,
        changes: VecDeque::new(),
        hashes: VecDeque::new(),
        since_save: 0,
        saved_fallen: u32::MAX,
        bled: HashMap::new(),
        oiled: None,
        waves: HashMap::new(),
        flaming: false,
    }));
    all.push((Arc::downgrade(db), h.clone()));
    Ok(h)
}

/// A signature of the place's changes (a block broken or fallen moves it).
fn signature(ch: &Changes) -> u64 {
    ch.iter().fold(0u64, |s, (id, st)| s.wrapping_add(u64::from(mix(mix(*id, u32::from(st.level)), st.drop_mm as u32))))
}

/// Step `db`'s grid on to `now_ms` from its clock (at most
/// [`MOST_STEPS`]), and save it every second it changed. Called by each
/// page's connection every [`STEP_MS`]: two pages on one arena do not step
/// it twice.
pub fn tick(db: &Arc<Db<Arena>>, now_ms: u64) -> Result<(), String> {
    let h = host(db)?;
    let mut h = h.lock().unwrap_or_else(|e| e.into_inner());
    let b = crate::place::get();
    let mut slow = Slow::new();
    let later = take_later(db);
    snow_changes_in(&mut h, &later);
    // (`R` moved the epoch on: start again from the store)
    let stored = db.read(|r| r.grid_clock.get(&0)).map_err(|e| e.to_string())?.unwrap_or_default();
    if stored.epoch != h.grid.epoch {
        h.grid = db.read(|r| Grid::load(b, r)).map_err(|e| format!("could not read the grid: {e}"))?;
        h.sig = None;
        h.seen_ch = None;
        h.generation += 1;
        h.since_save = 0;
        h.saved_fallen = u32::MAX;
        h.changes.clear();
        h.hashes.clear();
        h.oiled = None;
    }
    let last = *h.last_ms.get_or_insert(now_ms);
    let due = now_ms.saturating_sub(last) / STEP_MS;
    if due == 0 {
        return Ok(());
    }
    let steps = due.min(MOST_STEPS);
    h.last_ms = Some(if due > MOST_STEPS { now_ms } else { last + steps * STEP_MS });
    // (slice 7) what the bodies bled, retched and the tops' oil ran off,
    // spilt on the grid every LOOK_EVERY steps; the flames that light oil
    if (h.grid.step + steps) / LOOK_EVERY != h.grid.step / LOOK_EVERY {
        liquids(db, &mut h, now_ms)?;
    }
    slow.mark("liquids");
    if h.grid.is_empty() {
        h.grid.step += steps;
        // The last liquid may have evaporated between saves. Its deletion
        // still has to reach the store, even if nothing else ever moves.
        if !h.grid.dirty.is_empty() {
            let trace = h.save_due(db, steps)?;
            drop(h);
            if let Some(t) = trace { t.report(); }
        }
        return Ok(());
    }
    let (ch, levels, k) = db
        .read(|r| Ok((crate::matter::read(r)?, crate::water::levels(r, now_ms)?, Knobs::read(r)?)))
        .map_err(|e: fold3::Error| format!("could not read the place for the grid: {e}"))?;
    slow.mark("read");
    let sig = signature(&ch);
    if h.sig != Some(sig) {
        if h.sig.is_some() {
            // (Shellshock lag) gunfire breaks blocks many times a second:
            // forgetting every floor and waking every chunk each time cost
            // more than the bots. Only the chunks round the blocks that
            // changed are forgotten, unless very many did at once.
            let changed: Vec<u32> = match &h.seen_ch {
                Some(was) => {
                    let differs = |id: &u32| {
                        let (a, b) = (was.get(id).copied().unwrap_or_default(), ch.get(id).copied().unwrap_or_default());
                        a.level != b.level || a.drop_mm != b.drop_mm
                    };
                    let mut v: Vec<u32> = ch.keys().chain(was.keys()).copied().filter(|id| differs(id)).collect();
                    v.sort_unstable();
                    v.dedup();
                    v
                }
                None => Vec::new(),
            };
            if h.seen_ch.is_some() && !changed.is_empty() && changed.len() <= LOCAL_CHANGES && !whole_forgets() {
                h.grid.blocks_changed(b, &changed);
                note_forget(false);
            } else {
                h.grid.place_changed();
                note_forget(true);
            }
        }
        h.sig = Some(sig);
        h.seen_ch = Some(ch.clone());
    } else if h.seen_ch.is_none() {
        h.seen_ch = Some(ch.clone());
    }
    slow.mark("forget");
    let w = World { b, ch: &ch, levels: &levels };
    let mut melts = false;
    let began = std::time::Instant::now();
    let mut done = 0;
    for n in 0..steps {
        // (Shellshock lag) a step that ran long (a flood of spilt liquid
        // all moving) is not caught up on: the grid falls behind the clock
        // rather than freezing for many steps at once (one tick ran 18 s)
        if n > 0 && began.elapsed().as_millis() >= u128::from(STEP_MS) {
            h.last_ms = Some(now_ms);
            break;
        }
        h.grid.step(&w, &k);
        done += 1;
        if h.grid.step.is_multiple_of(HASH_EVERY) && (!h.grid.chunks.is_empty() || h.grid.fallen > 0 || h.grid.wind > 0) {
            let (s, sum) = (h.grid.step, h.grid.hash());
            h.hashes.push_back((s, sum));
            while h.hashes.len() > 8 {
                h.hashes.pop_front();
            }
        }
        melts |= h.grid.step.is_multiple_of(MELT_EVERY);
    }
    slow.mark("steps");
    // (slice 3) every fire melts the snow round it, every MELT_EVERY steps:
    // a change, sent to the pages (the fires are the server's)
    if melts && h.grid.fallen > 0 {
        melt_round_fires(db, &mut h, &w, &k, now_ms)?;
    }
    slow.mark("melt");
    // (slice 7) the oil aflame, for the fire's rules (`fire::sources`)
    if !h.grid.burning.is_empty() || h.flaming {
        let f = h.grid.flames();
        h.flaming = !f.is_empty();
        publish_flames(db, f);
    }
    slow.mark("flames");
    let trace = h.save_due(db, done)?;
    slow.mark("save");
    let awake = h.grid.active.len();
    drop(h); // formatting and stdout can block
    slow.report(done, ch.len(), awake);
    if let Some(t) = trace { t.report(); }
    Ok(())
}

impl Host {
    fn save_due(&mut self, db: &Db<Arena>, steps: u64) -> Result<Option<SaveTrace>, String> {
        self.since_save += steps;
        let drift_sum = self.grid.fallen.wrapping_add(self.grid.drifted.wrapping_mul(7));
        if self.since_save < SAVE_EVERY || (self.grid.dirty.is_empty() && self.grid.snow == 0 && drift_sum == self.saved_fallen) {
            return Ok(None);
        }
        let trace = persist(db, &mut self.grid)?;
        self.since_save = 0;
        self.saved_fallen = drift_sum;
        Ok(trace)
    }
}

/// (Shellshock lag) Where a slow grid tick spent its time: a `grid: slow
/// tick` line when one takes over [`SLOW_TICK_MS`], by part.
struct Slow {
    at: std::time::Instant,
    start: std::time::Instant,
    parts: [(&'static str, u128); 7],
    count: usize,
}

const SLOW_TICK_MS: u128 = 250;

impl Slow {
    fn new() -> Self {
        let now = std::time::Instant::now();
        Slow { at: now, start: now, parts: [("", 0); 7], count: 0 }
    }
    fn mark(&mut self, part: &'static str) {
        let now = std::time::Instant::now();
        self.parts[self.count] = (part, (now - self.at).as_millis());
        self.count += 1;
        self.at = now;
    }
    fn report(&self, steps: u64, changed: usize, active: usize) {
        let all = self.start.elapsed().as_millis();
        if all < SLOW_TICK_MS {
            return;
        }
        let parts: Vec<String> = self.parts[..self.count].iter().map(|(p, ms)| format!("{p} {ms}")).collect();
        println!("grid: slow tick {all} ms ({} ms) · {steps} steps, {changed} blocks changed, {active} chunks awake", parts.join(", "));
    }
}

/// (Shellshock lag) `GRID_WHOLE=1` forgets every floor on any change, as
/// before, to compare.
fn whole_forgets() -> bool {
    static W: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *W.get_or_init(|| std::env::var("GRID_WHOLE").is_ok_and(|v| v == "1"))
}

/// (Shellshock lag) The grid's own clock, always measured: one line a
/// minute while it runs, `grid: N ticks · busy X ms (p95 … max …) · forgot
/// floors L times round blocks, W times whole`.
struct Clock {
    took_us: Vec<u64>,
    local: u64,
    whole: u64,
    since: std::time::Instant,
}

fn clock() -> std::sync::MutexGuard<'static, Clock> {
    static C: std::sync::OnceLock<Mutex<Clock>> = std::sync::OnceLock::new();
    C.get_or_init(|| Mutex::new(Clock { took_us: Vec::new(), local: 0, whole: 0, since: std::time::Instant::now() }))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn note_forget(whole: bool) {
    let mut c = clock();
    if whole { c.whole += 1 } else { c.local += 1 }
}

/// A grid tick (`tick`) took `took`.
pub fn ticked(took: std::time::Duration) {
    let mut c = clock();
    c.took_us.push(took.as_micros() as u64);
    if c.since.elapsed() < std::time::Duration::from_secs(60) {
        return;
    }
    let mut v = std::mem::take(&mut c.took_us);
    v.sort_unstable();
    let busy: u64 = v.iter().sum();
    let at = |q: f64| v[((v.len() - 1) as f64 * q) as usize] as f64 / 1000.0;
    let line = format!(
        "grid: {} ticks · busy {:.0} ms (p50 {:.2} p95 {:.2} max {:.1} ms) · forgot floors {} times round blocks, {} times whole",
        v.len(),
        busy as f64 / 1000.0,
        at(0.5),
        at(0.95),
        at(1.0),
        c.local,
        c.whole
    );
    c.local = 0;
    c.whole = 0;
    c.since = std::time::Instant::now();
    drop(c);
    println!("{line}");
}

/// (Shellshock lag) The most blocks changed at once whose floors alone are
/// forgotten; more, and every floor is.
const LOCAL_CHANGES: usize = 256;

/// (Slice 7) Steps between the looks at what the bodies bled and the oil.
pub const LOOK_EVERY: u64 = 4;
/// (Slice 7) mm: how near a flame lights oil on the grid.
pub const LIGHT_MM: i32 = 300;

/// (Slice 7) What came to the grid since the last look: each body's blood
/// lost (a man's blood, the undead's ooze; an oily kind's leak comes by
/// the tops' oil) spilt where it stands; a retching body's new wave
/// (`liquid.vomit_ml`) spilt before it; each top's oil that rose (a pot,
/// a leak: `fire::spill`) run off as `liquid.oil_run_pm` of it; and each
/// flame (a burning block, a lit thing lying, a body aflame) beside oil
/// on the grid lights it. Changes, sent to the pages.
fn liquids(db: &Arc<Db<Arena>>, h: &mut Host, now_ms: u64) -> Result<(), String> {
    use crate::schema::BodyId;
    type Body = (BodyId, u64, [i32; 3], i32, u8, Option<u64>);
    let b = crate::place::get();
    let first = h.oiled.is_none();
    let (bodies, oil, flames, run_pm, vomit_ml, least) = db
        .read(|r| -> fold3::Result<(Vec<Body>, Vec<(u32, i32, [i32; 3])>, Vec<[i32; 3]>, i64, i64, i64)> {
            let mut bodies = Vec::new();
            for row in r.blood.iter() {
                let (body, blood) = row?;
                let Some(at) = r.stance.get(&body)? else { continue };
                let kind = crate::creature::row_of(r, body)?;
                let liquid = if kind.oily {
                    WATER
                } else if kind.ooze.is_some() {
                    OOZE
                } else {
                    BLOOD
                };
                let wave = r.retches.get(&body)?.filter(|w| now_ms >= w.since_ms).map(|w| (now_ms - w.since_ms) / w.every_ms.max(1));
                bodies.push((body, blood.left_ul, at.pos_mm, at.yaw_mrad, liquid, wave));
            }
            let ch = crate::matter::read(r)?;
            let mut oil = Vec::new();
            for row in r.fires.iter() {
                let (id, f) = row?;
                if f.oil_ml <= 0 {
                    continue;
                }
                let Some(bx) = crate::matter::box_of(b, &ch, id) else { continue };
                oil.push((id, f.oil_ml, [(bx[0] + bx[3]) / 2, bx[4], (bx[2] + bx[5]) / 2]));
            }
            let mut flames = crate::fire::flame_points(r, now_ms)?;
            for row in r.burning.iter() {
                let (body, f) = row?;
                if f.aflame != 0
                    && let Some(at) = r.stance.get(&body)?
                {
                    flames.push(at.pos_mm);
                }
            }
            let get = |key: &str| tuning::value_in(r, key).map(|v| v / 1000);
            Ok((bodies, oil, flames, get("liquid.oil_run_pm")?.clamp(0, 1000), get("liquid.vomit_ml")?.max(0), get("liquid.oil_least_um")? * PER_MM / 1000))
        })
        .map_err(|e| format!("could not read what bled for the grid: {e}"))?;
    for (body, left, at, yaw, liquid, wave) in bodies {
        let (was, rem) = h.bled.get(&body).copied().unwrap_or((left, 0));
        // (a litre is 250 000 units: a µl a quarter of one)
        if left < was && liquid != WATER {
            let lost = was - left + rem;
            let units = i64::try_from(lost / 4).unwrap_or(0);
            h.bled.insert(body, (left, lost % 4));
            if units > 0 {
                push(h, Change::Spill { at, units, kind: liquid });
            }
        } else {
            h.bled.insert(body, (left, rem));
        }
        match wave {
            Some(n) if h.waves.get(&body) != Some(&n) => {
                h.waves.insert(body, n);
                if vomit_ml > 0 {
                    let a = f64::from(yaw) / 1000.0;
                    let ahead = [at[0] - (a.sin() * 350.0) as i32, at[1], at[2] - (a.cos() * 350.0) as i32];
                    push(h, Change::Spill { at: ahead, units: vomit_ml * 250, kind: VOMIT });
                }
            }
            Some(_) => {}
            None => {
                h.waves.remove(&body);
            }
        }
    }
    let seen = h.oiled.get_or_insert_with(HashMap::new);
    let mut runs = Vec::new();
    let mut now: HashMap<u32, i32> = HashMap::new();
    for (id, ml, top) in oil {
        let was = seen.get(&id).copied().unwrap_or(0);
        if !first && ml > was {
            runs.push((top, i64::from(ml - was) * run_pm / 1000));
        }
        now.insert(id, ml);
    }
    *seen = now;
    for (top, ml) in runs {
        if ml > 0 {
            push(h, Change::Spill { at: top, units: ml * 250, kind: OIL });
        }
    }
    for p in flames {
        if h.grid.unlit_oil_near(p, LIGHT_MM, least) {
            push(h, Change::Ignite { at: p, r: LIGHT_MM });
        }
    }
    Ok(())
}

type Flames = (Weak<Db<Arena>>, Vec<[i32; 6]>);
static FLAMES: OnceLock<Mutex<Vec<Flames>>> = OnceLock::new();

/// (Slice 7) The oil aflame on `db`'s grid published (the boxes of
/// [`Grid::flames`]).
fn publish_flames(db: &Arc<Db<Arena>>, f: Vec<[i32; 6]>) {
    let mut all = FLAMES.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|(w, _)| w.strong_count() > 0);
    match all.iter_mut().find(|(w, _)| same(w, db)) {
        Some(e) => e.1 = f,
        None => all.push((Arc::downgrade(db), f)),
    }
}

/// (Slice 7) The oil aflame on `db`'s grid, as last published.
pub fn flames_of(db: &Db<Arena>) -> Vec<[i32; 6]> {
    let all = FLAMES.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
    all.iter().find(|(w, _)| same(w, db)).map(|(_, f)| f.clone()).unwrap_or_default()
}

thread_local! {
    static NOW_FLAMES: std::cell::RefCell<Vec<[i32; 6]>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// (Slice 7) `f` run with `db`'s burning oil as the fire's sources
/// ([`flames_now`]): the fire's rules read it there, as they read the
/// blocks burning.
pub fn with_flames<R>(db: &Db<Arena>, f: impl FnOnce() -> R) -> R {
    let fl = flames_of(db);
    NOW_FLAMES.with(|n| *n.borrow_mut() = fl);
    let out = f();
    NOW_FLAMES.with(|n| n.borrow_mut().clear());
    out
}

/// (Slice 7) The burning oil set by [`with_flames`] (none outside it).
pub fn flames_now() -> Vec<[i32; 6]> {
    NOW_FLAMES.with(|n| n.borrow().clone())
}

/// (Slice 3) The most fires that melt the snow at once.
const MELT_MOST: usize = 16;

/// (Slice 3) A `Melt` for each fire (a burning block, a lit thing lying)
/// whose own column still holds snow: `snow.melt_mm_min` over the
/// [`MELT_EVERY`] steps at its middle, within `snow.melt_r_mm`,
/// `snow.water_pm` of it left as water.
fn melt_round_fires(db: &Arc<Db<Arena>>, h: &mut Host, w: &World<'_>, k: &Knobs, now_ms: u64) -> Result<(), String> {
    let (points, rate, r, water_pm) = db
        .read(|rd| {
            let get = |key: &str| tuning::value_in(rd, key).map(|v| v / 1000);
            Ok((crate::fire::flame_points(rd, now_ms)?, get("snow.melt_mm_min")?, get("snow.melt_r_mm")?, get("snow.water_pm")?))
        })
        .map_err(|e: fold3::Error| format!("could not read the fires for the snow: {e}"))?;
    let units = rate * PER_MM * (MELT_EVERY * STEP_MS) as i64 / 60_000;
    if units <= 0 || r <= 0 {
        return Ok(());
    }
    for p in points.into_iter().take(MELT_MOST) {
        let (i, kk) = h.grid.column(p[0], p[2]);
        let Some((t, _, snow, _)) = h.grid.snow_here(w, i, kk, k.snow_most) else { continue };
        if snow <= 0 || (t - p[1]).abs() > MELT_MM {
            continue;
        }
        let c = Change::Melt { at: p, r: i32::try_from(r.min(3000)).unwrap_or(700), units: i32::try_from(units.min(100_000)).unwrap_or(0), water_pm: i32::try_from(water_pm.clamp(0, 1000)).unwrap_or(0) };
        push(h, c);
    }
    Ok(())
}

/// A change made at the grid's next step, and sent to the pages.
fn push(h: &mut Host, c: Change) {
    let s = h.grid.step + 1;
    h.grid.pending.push((s, c));
    h.seq += 1;
    let seq = h.seq;
    h.changes.push_back((seq, c.line(s)));
    while h.changes.len() > CHANGES_KEPT {
        h.changes.pop_front();
    }
}

/// The changes kept for the pages (a page that misses one asks for all).
const CHANGES_KEPT: usize = 256;

/// Write the chunks that changed and the clock (unless `R` cleared the
/// store since: then nothing).
pub fn save(db: &Db<Arena>, g: &mut Grid) -> Result<(), String> {
    persist(db, g).map(|_| ())
}

// Fold3 acquires graph and writer locks and creates the snapshot before
// entering the closure. The tail includes graph work, commit and hooks.
// All intervals are wall time, including any thread descheduling.
struct SaveTrace {
    step: u64,
    chunks: usize,
    cells: usize,
    at: std::time::Instant,
    prepare: u128,
    begin: u128,
    mutate: u128,
    tail: u128,
}

impl SaveTrace {
    fn lap(&mut self) -> u128 {
        let now = std::time::Instant::now();
        (now - std::mem::replace(&mut self.at, now)).as_micros()
    }

    fn report(&self) {
        println!(
            "stats: grid save step={} chunks={} cells={} prepare={}µs begin={}µs mutate={}µs tail={}µs",
            self.step, self.chunks, self.cells, self.prepare, self.begin, self.mutate, self.tail
        );
    }
}

fn persist(db: &Db<Arena>, g: &mut Grid) -> Result<Option<SaveTrace>, String> {
    let mut trace = crate::benchstat::on().then(|| SaveTrace {
        step: g.step, chunks: g.dirty.len(), cells: 0, at: std::time::Instant::now(),
        prepare: 0, begin: 0, mutate: 0, tail: 0,
    });
    let rows = g.rows(&g.dirty);
    if let Some(t) = &mut trace {
        t.cells = rows.iter().filter_map(|(_, row)| row.as_ref()).map(|row| row.cells.len()).sum();
    }
    let clock = GridClock {
        step: g.step,
        epoch: g.epoch,
        rain: g.rain,
        snow: g.snow,
        fallen: g.fallen,
        fall_rem: g.fall_rem,
        wind: g.wind,
        wind_dir: g.wind_dir,
        gust: g.gust,
        drifted: g.drifted,
        drift_rem: g.drift_rem,
        drift_oct: g.drift_oct,
        fog: g.fog,
    };
    if let Some(t) = &mut trace { t.prepare = t.lap(); }
    db.write(|tx| {
        if let Some(t) = &mut trace { t.begin = t.lap(); }
        if tx.read().grid_clock.get(&0)?.unwrap_or_default().epoch == clock.epoch {
            for (ck, row) in rows {
                match row {
                    Some(row) => tx.grid_cells.upsert(ck, row)?,
                    None => { tx.grid_cells.remove(&ck)?; }
                }
            }
            tx.grid_clock.upsert(0, clock)?;
        }
        if let Some(t) = &mut trace { t.mutate = t.lap(); }
        Ok(())
    })
    .map_err(|e| format!("could not save the grid: {e}"))?;
    if let Some(t) = &mut trace { t.tail = t.lap(); }
    // No mutation can race a save under the host lock. Keep the set's
    // capacity for next tick and leave every key dirty on a failed write.
    g.dirty.clear();
    Ok(trace)
}

/// A `pour <x> <y> <z> <litres>` line (the test aid): `litres` poured at
/// (x, y, z) mm, made at the grid's next step.
pub fn pour(db: &Arc<Db<Arena>>, at: [i32; 3], litres: i64) -> Result<(), String> {
    pour_as(db, at, litres, WATER)
}

/// (Slice 7) A `pour <x> <y> <z> <litres> <kind>` line (the test aid): a
/// liquid of `kind` poured (water as [`pour`]; the rest spilt on the 3 × 3
/// columns there).
pub fn pour_as(db: &Arc<Db<Arena>>, at: [i32; 3], litres: i64, kind: u8) -> Result<(), String> {
    if kind != AFLAME && !(1..=2000).contains(&litres) {
        return Err("a pour is 1 to 2000 litres".into());
    }
    if kind > OIL && kind != AFLAME {
        return Err("a liquid's kind is 0 (water) to 4 (oil), or 255 (light the oil there)".into());
    }
    let h = host(db)?;
    let mut h = h.lock().unwrap_or_else(|e| e.into_inner());
    // a litre is 2500 mm over one 20 mm column
    let units = litres * 1_000_000 / i64::from(VOXEL_MM * VOXEL_MM) * PER_MM;
    let s = h.grid.step + 1;
    // (slice 7, a test aid: kind AFLAME lights the oil within LIGHT_MM)
    let c = if kind == AFLAME { Change::Ignite { at, r: LIGHT_MM } } else if kind == WATER { Change::Pour { at, units } } else { Change::Spill { at, units, kind } };
    h.grid.pending.push((s, c));
    h.seq += 1;
    let seq = h.seq;
    h.changes.push_back((seq, c.line(s)));
    while h.changes.len() > CHANGES_KEPT {
        h.changes.pop_front();
    }
    Ok(())
}

/// (Slice 2) A `rain <pm>` line (the test aid, until slice 9's draw): the
/// rain's strength from the grid's next step on (sent to the pages as a
/// change), and kept in the grid's clock at once (the fire reads it there).
pub fn set_rain(db: &Arc<Db<Arena>>, pm: u16) -> Result<(), String> {
    if pm > 1000 {
        return Err("the rain is 0 to 1000 per mille".into());
    }
    let h = host(db)?;
    let mut h = h.lock().unwrap_or_else(|e| e.into_inner());
    let s = h.grid.step + 1;
    let c = Change::Rain { pm };
    h.grid.pending.push((s, c));
    h.seq += 1;
    let seq = h.seq;
    h.changes.push_back((seq, c.line(s)));
    while h.changes.len() > CHANGES_KEPT {
        h.changes.pop_front();
    }
    db.write(|tx| {
        let clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
        tx.grid_clock.upsert(0, GridClock { rain: pm, ..clock })
    })
    .map_err(|e| format!("could not keep the rain: {e}"))
}

/// (Slice 2) The rain's strength now (per mille), as the grid's clock keeps it.
pub fn rain_in(r: &ArenaRead<'_>) -> fold3::Result<i64> {
    Ok(r.grid_clock.get(&0)?.map_or(0, |c| i64::from(c.rain.min(1000))))
}

/// (Slice 3) A `snow <pm>` line (the test aid, until slice 9's draw): the
/// snowfall's strength from the grid's next step on, kept in the clock.
pub fn set_snow(db: &Arc<Db<Arena>>, pm: u16) -> Result<(), String> {
    if pm > 1000 {
        return Err("the snow is 0 to 1000 per mille".into());
    }
    let h = host(db)?;
    push(&mut h.lock().unwrap_or_else(|e| e.into_inner()), Change::Snow { pm });
    db.write(|tx| {
        let clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
        tx.grid_clock.upsert(0, GridClock { snow: pm, ..clock })
    })
    .map_err(|e| format!("could not keep the snow: {e}"))
}

/// (Slice 3) A `snowfill <mm>` line (the test aid): the snow fallen set so
/// open ground away from walls holds `mm` (every trodden or dug stack gone).
pub fn fill_snow(db: &Arc<Db<Arena>>, mm: i32) -> Result<(), String> {
    if !(0..=2000).contains(&mm) {
        return Err("a fill is 0 to 2000 mm".into());
    }
    let h = host(db)?;
    push(&mut h.lock().unwrap_or_else(|e| e.into_inner()), Change::Fill { units: u32::try_from(i64::from(mm) * PER_MM).unwrap_or(0) });
    Ok(())
}

/// (Slice 4) A `wind <pm> <dir> <gust>` line (the test aid, until slice
/// 9's draw): the wind from the grid's next step on (its strength and
/// gustiness per mille, the bearing it blows toward in degrees), kept in
/// the clock.
pub fn set_wind(db: &Arc<Db<Arena>>, pm: u16, dir: u16, gust: u16) -> Result<(), String> {
    if pm > 1000 || gust > 1000 || dir >= 360 {
        return Err("the wind is 0 to 1000 per mille, toward 0 to 359 degrees, gusting 0 to 1000 per mille".into());
    }
    let h = host(db)?;
    push(&mut h.lock().unwrap_or_else(|e| e.into_inner()), Change::Wind { pm, dir, gust });
    db.write(|tx| {
        let clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
        tx.grid_clock.upsert(0, GridClock { wind: pm, wind_dir: dir, gust, ..clock })
    })
    .map_err(|e| format!("could not keep the wind: {e}"))
}

/// (Slice 5) A `fog <pm>` line (the test aid, until slice 9's draw): the
/// fog's density from the grid's next step on (per mille), kept in the
/// clock. How it lies (low, in banks drifting with the wind, thinned by a
/// strong one) the pages work out from the grid's clock.
pub fn set_fog(db: &Arc<Db<Arena>>, pm: u16) -> Result<(), String> {
    if pm > 1000 {
        return Err("the fog is 0 to 1000 per mille".into());
    }
    let h = host(db)?;
    push(&mut h.lock().unwrap_or_else(|e| e.into_inner()), Change::Fog { pm });
    db.write(|tx| {
        let clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
        tx.grid_clock.upsert(0, GridClock { fog: pm, ..clock })
    })
    .map_err(|e| format!("could not keep the fog: {e}"))
}

/// (Slice 3) Whether `dir` is a unit vector in per mille (give or take).
fn unit(dir: [i32; 2]) -> bool {
    let n = i64::from(dir[0]) * i64::from(dir[0]) + i64::from(dir[1]) * i64::from(dir[1]);
    (900 * 900..=1100 * 1100).contains(&n)
}

/// (Slice 3) A `press <x> <y> <z> <dx> <dz> <hl> <hw>` line: a foot or a
/// body pressing the snow (`Change::Press`, `snow.pack_pm` of its loose
/// snow kept as packed).
pub fn press(db: &Arc<Db<Arena>>, at: [i32; 3], dir: [i32; 2], hl: i32, hw: i32) -> Result<(), String> {
    if !unit(dir) || !(10..=1200).contains(&hl) || !(10..=500).contains(&hw) {
        return Err("a press is a unit direction (per mille), 10 to 1200 mm long and 10 to 500 mm wide".into());
    }
    let keep = db.read(|r| tuning::value_in(r, "snow.pack_pm")).map_err(|e| e.to_string())? / 1000;
    snow_changes(db, &[Change::Press { at, dir, hl, hw, keep_pm: i32::try_from(keep.clamp(0, 1000)).unwrap_or(350) }])
}

/// (Slice 3) A `dig <x> <y> <z> <r> <dx> <dz> <pm>` line: a blow into the
/// snow (`Change::Dig`, `pm` of `snow.bite_mm` at its middle).
pub fn dig(db: &Arc<Db<Arena>>, at: [i32; 3], r: i32, dir: [i32; 2], pm: i32) -> Result<(), String> {
    if !unit(dir) || !(10..=600).contains(&r) || !(0..=1000).contains(&pm) {
        return Err("a dig is 10 to 600 mm round, a unit direction (per mille) and 0 to 1000 per mille of the bite".into());
    }
    let bite = db.read(|r| tuning::value_in(r, "snow.bite_mm")).map_err(|e| e.to_string())? / 1000 * PER_MM * i64::from(pm) / 1000;
    if bite <= 0 {
        return Ok(());
    }
    snow_changes(db, &[Change::Dig { at, r, dir, bite: i32::try_from(bite.min(200_000)).unwrap_or(0) }])
}

/// (Fix-ups: blood on snow) A `snowblood <kind> <x> <y> <z> <n> …` line:
/// drops of a liquid landed on the snow (a `Change::Stain` each
/// [`STAIN_SPOTS`]).
pub fn stain(db: &Arc<Db<Arena>>, kind: u8, spots: &[[i32; 4]]) -> Result<(), String> {
    let mut cs = Vec::new();
    for group in spots.chunks(STAIN_SPOTS) {
        let mut out = [[0; 4]; STAIN_SPOTS];
        for (o, s) in out.iter_mut().zip(group) {
            *o = [s[0], s[1], s[2], s[3].clamp(1, 15)];
        }
        cs.push(Change::Stain { kind: kind.clamp(1, OIL), count: u8::try_from(group.len()).unwrap_or(0), spots: out });
    }
    snow_changes(db, &cs)
}

/// (Shellshock lag) Changes to the snow from a socket's line (`press`,
/// `dig`, `stain`), made at the grid's next step where snow lies. A socket
/// never waits on a long grid tick: while one runs they are kept aside and
/// made at the start of the next ([`take_later`]).
fn snow_changes(db: &Arc<Db<Arena>>, cs: &[Change]) -> Result<(), String> {
    let h = host(db)?;
    let mut h = match h.try_lock() {
        Ok(h) => h,
        Err(std::sync::TryLockError::Poisoned(e)) => e.into_inner(),
        Err(std::sync::TryLockError::WouldBlock) => {
            let mut all = LATER.get_or_init(|| Mutex::new(Vec::new())).lock().unwrap_or_else(|e| e.into_inner());
            all.retain(|(w, _)| w.strong_count() > 0);
            match all.iter_mut().find(|(w, _)| same(w, db)) {
                Some((_, v)) if v.len() < LATER_MOST => v.extend_from_slice(cs),
                Some(_) => {}
                None => all.push((Arc::downgrade(db), cs.to_vec())),
            }
            return Ok(());
        }
    };
    snow_changes_in(&mut h, cs);
    Ok(())
}

fn snow_changes_in(h: &mut Host, cs: &[Change]) {
    if h.grid.fallen == 0 && h.grid.snow == 0 {
        return;
    }
    for &c in cs {
        push(h, c);
    }
}

/// The snow changes kept aside for `db` while its grid ticked.
fn take_later(db: &Db<Arena>) -> Vec<Change> {
    let Some(all) = LATER.get() else { return Vec::new() };
    let mut all = all.lock().unwrap_or_else(|e| e.into_inner());
    all.iter_mut().find(|(w, _)| same(w, db)).map(|(_, v)| std::mem::take(v)).unwrap_or_default()
}

static LATER: OnceLock<Mutex<Vec<(Weak<Db<Arena>>, Vec<Change>)>>> = OnceLock::new();
/// The most snow changes kept aside (more are dropped).
const LATER_MOST: usize = 4096;

/// The stack under a body's feet at `pos` (mm) on `db`'s grid: its top
/// and floor (mm). None with no grid kept or no liquid there. (The grid's
/// lock is taken first, then the store read: never inside a transaction.)
pub fn water_at(db: &Db<Arena>, pos: [i32; 3], now_ms: u64) -> fold3::Result<Option<(i32, i32)>> {
    let Some(h) = host_of(db) else { return Ok(None) };
    // (Shellshock lag) a `wet` line is read on its socket's thread: never
    // wait there on a long grid tick (the blows after it queued behind
    // it, once for 18 s). A busy grid counts as no water on the floor.
    let mut h = match h.try_lock() {
        Ok(h) => h,
        Err(std::sync::TryLockError::Poisoned(e)) => e.into_inner(),
        Err(std::sync::TryLockError::WouldBlock) => return Ok(None),
    };
    if h.grid.chunks.is_empty() {
        return Ok(None);
    }
    let b = crate::place::get();
    let (ch, levels) = db.read(|r| Ok((crate::matter::read(r)?, crate::water::levels(r, now_ms)?)))?;
    let w = World { b, ch: &ch, levels: &levels };
    Ok(h.grid.water_at(&w, pos[0], pos[1], pos[2]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::schema;

    fn world_parts() -> (&'static Built, Changes, Vec<i32>) {
        let b = crate::place::get();
        (b, Changes::new(), b.plan.basins.iter().map(|w| w.level).collect())
    }

    #[test]
    fn packed_floor_columns_preserve_empty_cells_and_block_order() {
        let rects = [
            SpanRect { x0: 0, x1: 2, z0: 0, z1: 3, span: [300, 500, 3] },
            SpanRect { x0: 1, x1: 99, z0: 2, z1: 99, span: [-800, 0, 9] },
            SpanRect { x0: 2, x1: 2, z0: 3, z1: 3, span: [450, 500, 1] },
        ];
        let packed = Spans::pack(&rects);
        for c in 0..CELLS {
            let x = c % CHUNK as usize;
            let z = c / CHUNK as usize;
            let expected: Vec<_> = rects.iter().filter(|r| r.x0 <= x && x <= r.x1 && r.z0 <= z && z <= r.z1).map(|r| r.span).collect();
            assert_eq!(packed.col(c), expected.as_slice());
        }
        assert_eq!(floor_below(packed.col(302), 500), Some((500, 1)));
    }

    #[test]
    fn cold_spill_reads_only_reachable_neighbours() {
        let (b, ch, levels) = world_parts();
        let w = World { b, ch: &ch, levels: &levels };
        let k = Knobs::defaults();
        for (col, count) in [(5050u16, 1), (5000, 2), (99, 3), (9900, 3)] {
            let mut cold = Grid::new(b);
            let mut eager = Grid::new(b);
            let (cx, cz) = (cold.cw / 2, cold.d / CHUNK / 2);
            for (dx, dz) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)] {
                eager.spans_for(&w, (cx + dx) * CHUNK, (cz + dz) * CHUNK);
            }
            for g in [&mut cold, &mut eager] {
                let ck = (cz * g.cw + cx) as u32;
                let cell = GridCell { col, water: 50000, ..GridCell::default() };
                g.chunks.entry(ck).or_default().insert(key(col, 0), cell);
                g.active.insert(ck);
                g.step(&w, &k);
            }
            assert_eq!(cold.spans.len(), count, "column {col}");
            assert_eq!(cold.hash(), eager.hash());
        }
    }

    /// The design's first test: what is poured in is what is stored, ran
    /// out (grates, the field's edge, the stream) and soaked away, step by
    /// step, on stone (the keep's flags) and on grass, until it rests.
    #[test]
    fn water_flow_conserves_water() {
        let (b, ch, levels) = world_parts();
        let w = World { b, ch: &ch, levels: &levels };
        let k = Knobs::defaults();
        let mut g = Grid::new(b);
        // 200 l on the keep's floor, 200 l on the field's grass near the
        // west wall's grate
        let keep = b.ground_at(0, 0, 3000).unwrap();
        g.pending.push((1, Change::Pour { at: [0, keep, 0], units: 5 * 250_000 }));
        let grass = b.ground_at(-31_400, 0, 3000).unwrap();
        g.pending.push((1, Change::Pour { at: [-31_400, grass, 0], units: 5 * 250_000 }));
        let mut rest_at = None;
        let t0 = std::time::Instant::now();
        for n in 0..2400 {
            g.step(&w, &k);
            if n % 200 == 0 {
                println!("hash at step {}: {}", g.step, g.hash());
                println!("step {n}: {} stacks, {} chunks awake, {:?}", g.chunks.values().map(|c| c.len()).sum::<usize>(), g.active.len(), t0.elapsed());
            }
            assert_eq!(g.poured, g.stored() + g.drained + g.soaked + g.dried, "step {n}");
            if rest_at.is_none() && g.active.is_empty() {
                rest_at = Some(n);
            }
        }
        println!("soaked {} units, dried {} units", g.soaked, g.dried);
        println!(
            "poured {} l: stored {} l, ran out {} l, soaked {} l; {} stacks; at rest from step {:?}",
            g.poured / 250_000,
            g.stored() / 250_000,
            g.drained / 250_000,
            g.soaked / 250_000,
            g.chunks.values().map(|c| c.len()).sum::<usize>(),
            rest_at
        );
        assert_eq!(g.poured, 10 * 250_000);
        assert!(g.drained > 0, "the west wall's grate takes some");
        assert!(g.soaked > 0, "the grass takes some");
        assert!(g.stored() > 0, "the keep's flags hold a puddle");
        // the puddle on the flags found its level: its tops within a mm
        let tops: Vec<i64> = g
            .chunks
            .iter()
            .flat_map(|(ck, c)| c.values().map(move |c| (*ck, *c)))
            .filter(|(ck, c)| {
                let (i, kz) = g.ik(*ck, c.col);
                (i - g.w / 2).abs() < 200 && (kz - g.d / 2).abs() < 200
            })
            .map(|(_, c)| top_of(c.floor, Some(&c)))
            .collect();
        let (lo, hi) = (tops.iter().min().unwrap(), tops.iter().max().unwrap());
        println!("the puddle: {} stacks, tops {lo}..{hi}", tops.len());
        assert!(hi - lo <= 300, "{lo}..{hi}");
    }

    /// (Slice 2) Rain gathers into the hollows' puddles, and what falls is
    /// what is stored, ran out, soaked, seeped or dried: no water made or
    /// lost by the rule. (The hashes printed are grid.js's: the page's
    /// grid steps the same.)
    #[test]
    fn rain_fills_the_hollows_and_conserves_water() {
        let (b, ch, levels) = world_parts();
        let w = World { b, ch: &ch, levels: &levels };
        let k = Knobs::defaults();
        let mut g = Grid::new(b);
        g.pending.push((1, Change::Rain { pm: 1000 }));
        g.pending.push((2400, Change::Rain { pm: 300 }));
        let t0 = std::time::Instant::now();
        for n in 0..3600 {
            g.step(&w, &k);
            assert_eq!(g.poured, g.stored() + g.drained + g.soaked + g.dried, "step {n}");
            if (n + 1) % 600 == 0 {
                println!("hash at step {}: {} ({} stacks, {:?})", g.step, g.hash(), g.chunks.values().map(|c| c.len()).sum::<usize>(), t0.elapsed());
            }
        }
        let hollows = g.hollows.as_ref().map_or(0, |(_, h)| h.len());
        println!("{hollows} hollows; poured {} l, stored {} l", g.poured / 250_000, g.stored() / 250_000);
        assert!(hollows > 20, "the field has its hollows");
        assert!(g.stored() > 0, "puddles stand");
        assert_eq!(g.rain, 300);
    }

    /// (Slice 7) Blood and oil spilt run, mix with the rain and drain by
    /// the same rule as water: what is spilt and rained is what is stored,
    /// ran out, soaked, dried or burnt; a stack never holds more dye than
    /// liquid; oil lit burns away. (The hashes printed are grid.js's.)
    #[test]
    fn liquids_run_mix_drain_and_burn_conserving_what_is_spilt() {
        let (b, ch, levels) = world_parts();
        let w = World { b, ch: &ch, levels: &levels };
        let k = Knobs::defaults();
        let mut g = Grid::new(b);
        let keep = b.ground_at(0, 0, 3000).unwrap();
        let grass = b.ground_at(-31_400, 0, 3000).unwrap();
        g.pending.push((1, Change::Spill { at: [0, keep, 0], units: 3 * 250_000, kind: BLOOD }));
        g.pending.push((1, Change::Spill { at: [-31_000, grass, 400], units: 2 * 250_000, kind: OIL }));
        g.pending.push((5, Change::Spill { at: [-31_200, grass, -300], units: 2 * 250_000, kind: OOZE }));
        g.pending.push((40, Change::Pour { at: [200, keep, 0], units: 5 * 250_000 }));
        g.pending.push((200, Change::Rain { pm: 1000 }));
        g.pending.push((300, Change::Ignite { at: [-31_000, grass, 400], r: 300 }));
        let mut burnt = false;
        for n in 0..2400 {
            g.step(&w, &k);
            assert_eq!(g.poured, g.stored() + g.drained + g.soaked + g.dried, "step {n}");
            for c in g.chunks.values().flat_map(|c| c.values()) {
                assert!(c.dye <= c.water, "step {n}: dye {} over water {}", c.dye, c.water);
            }
            burnt |= !g.burning.is_empty();
            if (n + 1) % 200 == 0 {
                let dye: u64 = g.chunks.values().flat_map(|c| c.values()).map(|c| u64::from(c.dye)).sum();
                println!("hash at step {}: {} ({} stacks, dye {dye}, {} burning chunks)", g.step, g.hash(), g.chunks.values().map(|c| c.len()).sum::<usize>(), g.burning.len());
            }
        }
        assert!(burnt, "the oil caught");
        assert!(g.burning.is_empty(), "and burnt out");
        let blood = g.chunks.values().flat_map(|c| c.values()).filter(|c| c.kind == BLOOD && c.dye > 0).count();
        println!("blood stacks left {blood}; drained {} l, soaked {} l, dried {} l", g.drained / 250_000, g.soaked / 250_000, g.dried / 250_000);
    }

    /// (Fix-ups: blood on snow) drops landing on the snow stain their
    /// column and a share of the four round it; on bare ground, nothing;
    /// the stain is in the hash (the page's grid keeps the same rule).
    #[test]
    fn blood_on_the_snow_stains_its_columns() {
        let (b, ch, levels) = world_parts();
        let w = World { b, ch: &ch, levels: &levels };
        let k = Knobs::defaults();
        let grass = b.ground_at(-31_400, 0, 3000).unwrap();
        let spots = |n| {
            let mut s = [[0; 4]; STAIN_SPOTS];
            s[0] = [-31_400, grass + 200, 3000, n];
            s
        };
        // bare: no stain
        let mut g = Grid::new(b);
        g.pending.push((1, Change::Stain { kind: BLOOD, count: 1, spots: spots(8) }));
        g.step(&w, &k);
        assert!(g.chunks.values().flat_map(|c| c.values()).all(|c| c.stain == 0), "no snow, no stain");
        // 200 mm of snow: stained, the four round it a quarter as much
        let mut g = Grid::new(b);
        g.pending.push((1, Change::Fill { units: 200 * u32::try_from(PER_MM).unwrap() }));
        g.step(&w, &k);
        let before = g.hash();
        g.pending.push((g.step + 1, Change::Stain { kind: BLOOD, count: 1, spots: spots(8) }));
        g.step(&w, &k);
        let mut n: Vec<u8> = g.chunks.values().flat_map(|c| c.values()).filter(|c| c.stain > 0).map(|c| c.stain).collect();
        n.sort_unstable();
        assert_eq!(n, vec![(BLOOD << 4) | 2, (BLOOD << 4) | 2, (BLOOD << 4) | 2, (BLOOD << 4) | 2, (BLOOD << 4) | 8], "the column and the four round it");
        assert_ne!(g.hash(), before, "the stain is in the hash");
    }

    /// The design's second: a body's depth read from the grid.
    #[test]
    fn a_bodys_depth_is_read_from_the_grid() {
        let db = Arc::new(schema::memory());
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let b = crate::place::get();
        let keep = b.ground_at(0, 0, 3000).unwrap();
        assert_eq!(water_at(&db, [0, keep, 0], 0).unwrap(), None, "dry");
        pour(&db, [0, keep, 0], 50).unwrap();
        let mut t = 1000;
        tick(&db, t).unwrap();
        for _ in 0..40 {
            t += STEP_MS;
            tick(&db, t).unwrap();
        }
        let (top, floor) = water_at(&db, [0, keep, 0], t).unwrap().expect("wet");
        println!("50 l poured on the keep's floor at {keep} mm: {} mm deep there after 2 s", top - floor);
        assert_eq!(floor, keep);
        assert!(top > floor);
        // standing a metre over it (on nothing there), it reads nothing
        assert_eq!(water_at(&db, [0, keep + 1000, 0], t).unwrap().map(|w| w.1), Some(keep), "the floor under");
        // the server holds a body's drowning to it: too shallow to drown in
        let mut load = crate::water::Load::default();
        assert!(crate::water::wet(&db, crate::bodies::CLONE, [0, keep, 0], true, t, &mut load).is_err());
    }

    #[test]
    fn grid_save_retries_dirty_chunks_after_fold3_rejects_a_write() {
        let db = Arc::new(Arena::memory().options_with(|o| o.tx_memory_limit = 32 * 1024).build().unwrap());
        let h = host(&db).unwrap();
        let mut h = h.lock().unwrap();
        for ck in 0..2048 {
            h.grid.chunks.entry(ck).or_default().insert(key(0, 0), GridCell { water: 100, ..GridCell::default() });
            h.grid.dirty.insert(ck);
        }
        // A large write exceeds this test store's transaction budget.
        assert!(h.save_due(&db, SAVE_EVERY).is_err());
        assert_eq!(h.since_save, SAVE_EVERY);
        assert_eq!(h.grid.dirty.len(), 2048);
        assert!(!db.read(|r| r.grid_cells.contains(&0)).unwrap());
        // The same batch fits a normally sized store, with no new edits.
        let normal = schema::memory();
        h.save_due(&normal, 1).unwrap();
        assert_eq!(h.since_save, 0);
        assert!(h.grid.dirty.is_empty());
        assert_eq!(normal.read(|r| Grid::load(crate::place::get(), r)).unwrap().hash(), h.grid.hash());
    }

    #[test]
    fn empty_grid_flushes_last_removal_and_stale_save_cannot_revive_it() {
        let db = Arc::new(schema::memory());
        let h = host(&db).unwrap();
        let mut stale = {
            let mut h = h.lock().unwrap();
            h.grid.chunks.entry(0).or_default().insert(key(0, 0), GridCell { water: 100, ..GridCell::default() });
            h.grid.dirty.insert(0);
            h.save_due(&db, SAVE_EVERY).unwrap();
            h.grid.chunks.remove(&0);
            h.grid.dirty.insert(0);
            db.read(|r| Grid::load(crate::place::get(), r)).unwrap()
        };
        for i in 0..SAVE_EVERY {
            tick(&db, 1000 + i * STEP_MS).unwrap();
        }
        assert!(db.read(|r| r.grid_cells.contains(&0)).unwrap());
        tick(&db, 1000 + SAVE_EVERY * STEP_MS).unwrap();
        assert!(!db.read(|r| r.grid_cells.contains(&0)).unwrap());
        db.write(|tx| clear(tx, None)).unwrap();
        stale.dirty.insert(0);
        save(&db, &mut stale).unwrap();
        let back = db.read(|r| Grid::load(crate::place::get(), r)).unwrap();
        assert!(back.chunks.is_empty());
        assert_ne!(back.epoch, stale.epoch);
    }

    /// The design's third: the grid saved and read back with the run; `R`
    /// clears it.
    #[test]
    fn the_grid_is_saved_and_read_back_with_the_run() {
        let db = Arc::new(schema::memory());
        crate::bodies::ensure_spawned(&db).unwrap();
        crate::arms::seed(&db).unwrap();
        let b = crate::place::get();
        let keep = b.ground_at(0, 0, 3000).unwrap();
        pour(&db, [1000, keep, 1000], 30).unwrap();
        let mut t = 1000;
        for _ in 0..60 {
            tick(&db, t).unwrap();
            t += STEP_MS;
        }
        let h = host(&db).unwrap();
        let (sum, step, stored) = {
            let mut h = h.lock().unwrap();
            save(&db, &mut h.grid).unwrap();
            (h.grid.hash(), h.grid.step, h.grid.stored())
        };
        assert!(stored > 0);
        let back = db.read(|r| Grid::load(b, r)).unwrap();
        assert_eq!((back.hash(), back.step, back.stored()), (sum, step, stored), "read back as it was");
        // `R` clears it, and the grid in memory starts again
        crate::bodies::reset(&db).unwrap();
        tick(&db, t + 1000).unwrap();
        assert!(h.lock().unwrap().grid.chunks.is_empty());
        assert!(db.read(|r| Grid::load(b, r)).unwrap().chunks.is_empty());
    }
}
