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

/// The `water.*` knobs the grid reads, in its units (hundredths of a mm
/// a step or a minute, per mille).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Knobs {
    pub flow_pm: i64,
    pub keep_pm: i64,
    pub film: i64,
    /// a minute, by pattern: grass, earth
    pub soak_grass: i64,
    pub soak_earth: i64,
}

impl Knobs {
    pub fn read(r: &ArenaRead<'_>) -> fold3::Result<Knobs> {
        let get = |k: &str| tuning::value_in(r, k).map(|v| v / 1000);
        Ok(Knobs {
            flow_pm: get("water.flow_pm")?,
            keep_pm: get("water.keep_pm")?,
            film: get("water.film_um")? * PER_MM / 1000,
            soak_grass: get("water.soak_grass_mm_min")? * PER_MM,
            soak_earth: get("water.soak_earth_mm_min")? * PER_MM,
        })
    }
    pub fn defaults() -> Knobs {
        Knobs { flow_pm: 250, keep_pm: 900, film: 200, soak_grass: 200, soak_earth: 100 }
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
}

impl Change {
    pub fn line(&self, step: u64) -> String {
        match self {
            Change::Pour { at, units } => format!("gridc {step} pour {} {} {} {units}", at[0], at[1], at[2]),
        }
    }
}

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
    pub chunks: HashMap<u32, HashMap<u32, GridCell>>,
    active: HashSet<u32>,
    pub step: u64,
    pub epoch: u32,
    pub pending: Vec<(u64, Change)>,
    spans: HashMap<(i32, i32), Spans>,
    grates: Vec<[i32; 4]>,
    /// (the counts: what was poured in, ran out or drained, soaked away)
    pub poured: i64,
    pub drained: i64,
    pub soaked: i64,
    /// chunks changed since the last save
    pub dirty: HashSet<u32>,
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
            chunks: HashMap::new(),
            active: HashSet::new(),
            step: 0,
            epoch: 0,
            pending: Vec::new(),
            spans: HashMap::new(),
            grates: b.plan.grates.iter().map(|g| g.at).collect(),
            poured: 0,
            drained: 0,
            soaked: 0,
            dirty: HashSet::new(),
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
        self.active.extend(self.chunks.keys().copied());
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
        self.chunks.is_empty() && self.pending.is_empty()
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
        }
    }

    /// Soak (hundredths of a mm) at step `s` for a minute's `rate`.
    fn soak_at(rate: i64, s: u64) -> i64 {
        if rate <= 0 {
            return 0;
        }
        let per = |n: u64| rate * i64::try_from(n).unwrap_or(0) * STEP_MS as i64 / 60_000;
        per(s) - per(s.saturating_sub(1))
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
        self.step = s;
        if self.chunks.is_empty() {
            self.active.clear();
            return;
        }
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
        // pass 1: each stack's outflows, from the tops as they were
        struct Out {
            ck: u32,
            key: u32,
            flow: [i32; 4],
            to: [Target; 4],
            soak: i64,
            /// (water left on a floor that soaks it: kept awake)
            soaking: bool,
            /// (a grate: the water it had, gone)
            drain: Option<u32>,
        }
        let mut outs: Vec<Out> = Vec::new();
        let dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)];
        for &ck in &todo {
            let mut keys: Vec<u32> = self.chunks[&ck].keys().copied().collect();
            keys.sort_unstable();
            for kk in keys {
                let c = self.chunks[&ck][&kk];
                if c.water == 0 && c.flow == [0; 4] {
                    continue;
                }
                let (i, kz) = self.ik(ck, c.col);
                let mut o = Out { ck, key: kk, flow: [0; 4], to: [Target::None; 4], soak: 0, soaking: false, drain: None };
                if self.in_grate(i, kz) {
                    o.drain = Some(c.water);
                    outs.push(o);
                    continue;
                }
                let water = i64::from(c.water);
                let top = top_of(c.floor, Some(&c));
                if water >= k.film {
                    let top_mm = i32::try_from(ceil_div64(top, PER_MM)).unwrap_or(i32::MAX);
                    for (d, (dx, dz)) in dirs.iter().enumerate() {
                        let (ni, nk) = (i + dx, kz + dz);
                        let found = {
                            let spans = self.col_spans(w, ni, nk);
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
                                    } else if let Some(l) = self.held(w, ni, nk).filter(|l| nf < *l) {
                                        (Target::Gone, i64::from(l) * PER_MM)
                                    } else {
                                        let (nck, nkey) = (self.chunk_of(ni, nk), key(Self::col_of(ni, nk), nf));
                                        (Target::Cell(nck, nkey), top_of(nf, self.cell(nck, nkey)))
                                    }
                                }
                            }
                        };
                        if to == Target::None {
                            continue;
                        }
                        let diff = (top - top_n).min(i64::from(i32::MAX));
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
                let out: i64 = o.flow.iter().map(|&f| i64::from(f)).sum();
                let rate = soak_of.get(usize::from(c.mat)).copied().unwrap_or(0);
                o.soak = Self::soak_at(rate, s).min(water - out).max(0);
                o.soaking = rate > 0 && water - out - o.soak > 0;
                outs.push(o);
            }
        }
        // pass 2: the water moves
        let mut moved: HashSet<u32> = HashSet::new();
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
                c.water = (i64::from(c.water) - out - o.soak) as u32;
                c.flow = o.flow;
                self.soaked += o.soak;
            }
            if before != (c.water, c.flow) || o.soak > 0 || o.soaking || c.flow != [0; 4] {
                moved.insert(o.ck);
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
                        let m = floor_below(self.col_spans(w, ni, nk), nf).map_or(255, |(_, m)| u8::try_from(m).unwrap_or(255));
                        let n = self.chunks.entry(nck).or_default().entry(nkey).or_insert(GridCell {
                            col: key_col(nkey),
                            floor: nf,
                            mat: m,
                            kind: WATER,
                            ..GridCell::default()
                        });
                        n.water = u32::try_from(i64::from(n.water) + f).unwrap_or(u32::MAX);
                        moved.insert(nck);
                    }
                }
            }
        }
        // the empty stacks go; the chunks that moved stay awake
        for ck in &moved {
            if let Some(chunk) = self.chunks.get_mut(ck) {
                chunk.retain(|_, c| c.water > 0 || c.flow != [0; 4] || c.packed > 0 || c.loose > 0 || c.ice > 0);
                if chunk.is_empty() {
                    self.chunks.remove(ck);
                }
            }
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
        let mut out = format!("grid\nat {} {}\n", self.epoch, self.step);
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
    fn rows(&self, cks: &HashSet<u32>) -> Vec<(u32, Option<GridChunk>)> {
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
        for row in r.grid_cells.iter() {
            let (ck, chunk) = row?;
            let cells: HashMap<u32, GridCell> = chunk.cells.into_iter().map(|c| (key(c.col, c.floor), c)).collect();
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
    tx.grid_clock.upsert(0, GridClock { step: clock.step, epoch: clock.epoch.wrapping_add(1) })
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
    let (epoch, step) = (g.epoch, g.step);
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
        tx.grid_clock.upsert(0, GridClock { step, epoch })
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
            assert_eq!(g.poured, g.stored() + g.drained + g.soaked, "step {n}");
            if rest_at.is_none() && g.active.is_empty() {
                rest_at = Some(n);
            }
        }
        println!("soaked {} units", g.soaked);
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
