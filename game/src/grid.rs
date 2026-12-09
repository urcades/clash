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
/// The liquids' kinds (slice 7 adds the rest).
pub const WATER: u8 = 0;
/// mm: a body's feet stand on a floor up to this far over them.
const FEET_MM: i32 = 100;
/// The most pours one connection may make a second.
pub const PER_SECOND: u32 = 4;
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
        })
    }
    pub fn defaults() -> Knobs {
        Knobs { flow_pm: 250, keep_pm: 900, film: 800, dry: 600, still: 20, soak_grass: 200, soak_earth: 100, seep: 50, hollow_ml_min: 3000, hollow_chunks: 6, puddle_ml: 1000 }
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
}

impl Change {
    pub fn line(&self, step: u64) -> String {
        match self {
            Change::Pour { at, units } => format!("gridc {step} pour {} {} {} {units}", at[0], at[1], at[2]),
            Change::Rain { pm } => format!("gridc {step} rain {pm}"),
        }
    }
}

/// (Slice 2) A hollow: a column the rain round it gathers into, and its top
/// (mm).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Hollow {
    pub i: i32,
    pub k: i32,
    pub top: i32,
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

impl Spans {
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

    /// Forget the floors (a block changed).
    pub fn place_changed(&mut self) {
        self.spans.clear();
        self.hollows = None;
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
        let mut per: Vec<Vec<[i32; 3]>> = vec![Vec::new(); CELLS];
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
            for k in c0..=c1 {
                for i in a0..=a1 {
                    per[((k - k0) * CHUNK + (i - i0)) as usize].push([bx[1], bx[4], m]);
                }
            }
        }
        let mut start = Vec::with_capacity(CELLS + 1);
        let mut s = Vec::new();
        for list in per {
            start.push(s.len() as u32);
            s.extend(list);
        }
        start.push(s.len() as u32);
        Spans { start, s }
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
        self.chunks.is_empty() && self.pending.is_empty() && self.rain == 0
    }

    /// The liquid on the grid, in all (hundredths of a mm over a column).
    pub fn stored(&self) -> i64 {
        self.chunks.values().flat_map(|c| c.values()).map(|c| i64::from(c.water)).sum()
    }

    /// Add `units` of water to the stack on column (i, k)'s highest floor
    /// at or under `y`; none outside the field or over nothing.
    fn add(&mut self, w: &World<'_>, i: i32, k: i32, y: i32, units: i64) {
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
        self.poured += units;
        self.active.insert(ck);
        self.dirty.insert(ck);
        // (made at the coming step: woken for it)
        self.wake(i, k, (self.step + 1) as i64);
    }

    fn apply(&mut self, w: &World<'_>, c: Change) {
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
            Change::Rain { pm } => self.rain = pm.min(1000),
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
                        best = Some(Hollow { i, k, top });
                    }
                }
                out.extend(best);
            }
        }
        out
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
        let full = i64::from(self.rain) * k.puddle_ml * 250 / 1000;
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
    fn settle(&mut self, s: u64, k: &Knobs, soak_of: &[i64]) {
        let mut due: Vec<u32> = self.chunks.keys().copied().filter(|ck| (s + u64::from(*ck)) % SETTLE == 0).collect();
        due.sort_unstable();
        let si = s as i64;
        for ck in due {
            let n = ((s + u64::from(ck)) / SETTLE) as i64;
            let per = |rate: i64, n: i64| (rate * n * SETTLE as i64 * STEP_MS as i64).div_euclid(60_000);
            let mut changed = false;
            let mut woken: Vec<u16> = Vec::new();
            let Some(chunk) = self.chunks.get_mut(&ck) else { continue };
            for c in chunk.values_mut() {
                if c.water == 0 {
                    continue;
                }
                let was = c.water;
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
                if c.water > 0 && i64::from(c.water) < k.dry {
                    self.dried += i64::from(c.water);
                    c.water = 0;
                    changed = true;
                }
                // (slice 2: a stack only thinned does not wake its
                // neighbours (its top fell no more than theirs did); one
                // dried away does)
                if c.water != was && c.water == 0 {
                    woken.push(c.col);
                }
            }
            chunk.retain(|_, c| c.water > 0 || c.flow != [0; 4] || c.packed > 0 || c.loose > 0 || c.ice > 0);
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
            self.apply(w, c);
        }
        // (slice 2) the rain gathered into the hollows
        self.rain_on(w, s, k);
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
        self.settle(s, k, &soak_of);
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
        // the floors of those chunks and the ones beside them, worked out
        for &ck in &todo {
            let (cx, cz) = (ck as i32 % self.cw, ck as i32 / self.cw);
            for (dx, dz) in [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)] {
                self.spans_for(w, (cx + dx) * CHUNK, (cz + dz) * CHUNK);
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
        }
        let mut outs: Vec<Out> = Vec::new();
        let dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)];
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
                let mut o = Out { ck, key: kk, flow: [0; 4], to: [Target::None; 4], drain: None };
                if near_grate && self.in_grate(i, kz) {
                    o.drain = Some(c.water);
                    outs.push(o);
                    continue;
                }
                let water = i64::from(c.water);
                // (a film too thin to run, at rest: nothing to do)
                if water < k.film && c.flow == [0; 4] {
                    continue;
                }
                let top = top_of(c.floor, Some(c));
                if water >= k.film {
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
                        let f = (i64::from(c.flow[d]) * k.keep_pm).div_euclid(1000) + (diff * k.flow_pm).div_euclid(1000);
                        o.flow[d] = f.clamp(0, i64::from(i32::MAX)) as i32;
                        o.to[d] = to;
                    }
                    let sum: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                    if sum > water {
                        for f in &mut o.flow {
                            *f = (i64::from(*f) * water / sum) as i32;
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
                c.flow = [0; 4];
            } else {
                let out: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                c.water = (i64::from(c.water) - out) as u32;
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
                        self.wake(ni, nk, si);
                        moved.insert(nck);
                    }
                }
            }
        }
        // the empty stacks go (each was stepped, so its chunk moved)
        for (ck, kk) in empties {
            let Some(chunk) = self.chunks.get_mut(&ck) else { continue };
            if chunk.get(&kk).is_some_and(|c| c.water == 0 && c.flow == [0; 4] && c.packed == 0 && c.loose == 0 && c.ice == 0) {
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
    }

    /// The order-free sum of every stack (the pages' check).
    pub fn hash(&self) -> u32 {
        let mut sum = 0u32;
        for (&ck, chunk) in &self.chunks {
            for c in chunk.values() {
                let mut h = 0x811c_9dc5u32;
                for v in [ck, u32::from(c.col), c.floor as u32, u32::from(c.mat), u32::from(c.packed), c.loose, u32::from(c.ice), c.water, u32::from(c.kind), u32::from(c.tint), c.flow[0] as u32, c.flow[1] as u32, c.flow[2] as u32, c.flow[3] as u32] {
                    h = mix(h, v);
                }
                sum = sum.wrapping_add(h);
            }
        }
        sum
    }

    /// The `grid` frame: everything, for a page that has nothing (or
    /// asked again): `grid`, `at <epoch> <step>`, a `c` line a stack
    /// (chunk, column, floor, mat, packed, loose, ice, water, kind, tint,
    /// the four outflows), then the changes still to come (`gridc` lines).
    pub fn frame(&self) -> String {
        let mut out = format!("grid\nat {} {} {}\n", self.epoch, self.step, self.rain);
        let mut cks: Vec<&u32> = self.chunks.keys().collect();
        cks.sort_unstable();
        for ck in cks {
            let mut cells: Vec<&GridCell> = self.chunks[ck].values().collect();
            cells.sort_unstable_by_key(|c| key(c.col, c.floor));
            for c in cells {
                out.push_str(&format!(
                    "c {ck} {} {} {} {} {} {} {} {} {} {} {} {} {}\n",
                    c.col, c.floor, c.mat, c.packed, c.loose, c.ice, c.water, c.kind, c.tint, c.flow[0], c.flow[1], c.flow[2], c.flow[3]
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
        for row in r.grid_cells.iter() {
            let (ck, chunk) = row?;
            let cells: FxMap<u32, GridCell> = chunk.cells.into_iter().map(|c| (key(c.col, c.floor), c)).collect();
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
/// again from the empty store).
pub fn clear(tx: &mut ArenaWrite<'_>) -> fold3::Result<()> {
    let clock = tx.read().grid_clock.get(&0)?.unwrap_or_default();
    tx.grid_cells.clear()?;
    tx.grid_clock.upsert(0, GridClock { step: clock.step, epoch: clock.epoch.wrapping_add(1), rain: clock.rain })
}

/// One arena's grid in memory, and what its pages are sent.
pub struct Host {
    pub grid: Grid,
    last_ms: Option<u64>,
    /// the place's changes the floors were worked out from (a signature)
    sig: Option<u64>,
    /// moved on when the grid is loaded again (`R`): every page is sent all
    pub generation: u64,
    /// the changes made, numbered, for the pages (`gridc` lines)
    pub seq: u64,
    pub changes: VecDeque<(u64, String)>,
    /// the sums at every [`HASH_EVERY`]th step, for the pages
    pub hashes: VecDeque<(u64, u32)>,
    since_save: u64,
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
        generation: 1,
        seq: 0,
        changes: VecDeque::new(),
        hashes: VecDeque::new(),
        since_save: 0,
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
    // (`R` moved the epoch on: start again from the store)
    let stored = db.read(|r| r.grid_clock.get(&0)).map_err(|e| e.to_string())?.unwrap_or_default();
    if stored.epoch != h.grid.epoch {
        h.grid = db.read(|r| Grid::load(b, r)).map_err(|e| format!("could not read the grid: {e}"))?;
        h.sig = None;
        h.generation += 1;
        h.changes.clear();
        h.hashes.clear();
    }
    let last = *h.last_ms.get_or_insert(now_ms);
    let due = now_ms.saturating_sub(last) / STEP_MS;
    if due == 0 {
        return Ok(());
    }
    let steps = due.min(MOST_STEPS);
    h.last_ms = Some(if due > MOST_STEPS { now_ms } else { last + steps * STEP_MS });
    if h.grid.is_empty() {
        h.grid.step += steps;
        return Ok(());
    }
    let (ch, levels, k) = db
        .read(|r| Ok((crate::matter::read(r)?, crate::water::levels(r, now_ms)?, Knobs::read(r)?)))
        .map_err(|e: fold3::Error| format!("could not read the place for the grid: {e}"))?;
    let sig = signature(&ch);
    if h.sig != Some(sig) {
        if h.sig.is_some() {
            h.grid.place_changed();
        }
        h.sig = Some(sig);
    }
    let w = World { b, ch: &ch, levels: &levels };
    for _ in 0..steps {
        h.grid.step(&w, &k);
        if h.grid.step.is_multiple_of(HASH_EVERY) && !h.grid.chunks.is_empty() {
            let (s, sum) = (h.grid.step, h.grid.hash());
            h.hashes.push_back((s, sum));
            while h.hashes.len() > 8 {
                h.hashes.pop_front();
            }
        }
    }
    h.since_save += steps;
    if h.since_save >= SAVE_EVERY && !h.grid.dirty.is_empty() {
        h.since_save = 0;
        save(db, &mut h.grid)?;
    }
    Ok(())
}

/// Write the chunks that changed and the clock (unless `R` cleared the
/// store since: then nothing).
pub fn save(db: &Db<Arena>, g: &mut Grid) -> Result<(), String> {
    let dirty = std::mem::take(&mut g.dirty);
    let rows = g.rows(&dirty);
    let (epoch, step, rain) = (g.epoch, g.step, g.rain);
    db.write(|tx| {
        if tx.read().grid_clock.get(&0)?.unwrap_or_default().epoch != epoch {
            return Ok(());
        }
        for (ck, row) in rows {
            match row {
                Some(row) => tx.grid_cells.upsert(ck, row)?,
                None => {
                    tx.grid_cells.remove(&ck)?;
                }
            }
        }
        tx.grid_clock.upsert(0, GridClock { step, epoch, rain })
    })
    .map_err(|e| format!("could not save the grid: {e}"))
}

/// A `pour <x> <y> <z> <litres>` line (the test aid): `litres` poured at
/// (x, y, z) mm, made at the grid's next step.
pub fn pour(db: &Arc<Db<Arena>>, at: [i32; 3], litres: i64) -> Result<(), String> {
    if !(1..=2000).contains(&litres) {
        return Err("a pour is 1 to 2000 litres".into());
    }
    let h = host(db)?;
    let mut h = h.lock().unwrap_or_else(|e| e.into_inner());
    // a litre is 2500 mm over one 20 mm column
    let units = litres * 1_000_000 / i64::from(VOXEL_MM * VOXEL_MM) * PER_MM;
    let s = h.grid.step + 1;
    let c = Change::Pour { at, units };
    h.grid.pending.push((s, c));
    h.seq += 1;
    let seq = h.seq;
    h.changes.push_back((seq, c.line(s)));
    while h.changes.len() > 64 {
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
    while h.changes.len() > 64 {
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

/// The stack under a body's feet at `pos` (mm) on `db`'s grid: its top
/// and floor (mm). None with no grid kept or no liquid there. (The grid's
/// lock is taken first, then the store read: never inside a transaction.)
pub fn water_at(db: &Db<Arena>, pos: [i32; 3], now_ms: u64) -> fold3::Result<Option<(i32, i32)>> {
    let Some(h) = host_of(db) else { return Ok(None) };
    let mut h = h.lock().unwrap_or_else(|e| e.into_inner());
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
