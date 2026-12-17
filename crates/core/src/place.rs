//! The place's queries (`game/client/place.js`): what is near a box, whether
//! a body's hull hits a block, the ground under a point.
//!
//! The page builds the place (`Place.build`) and keeps it; this is a mirror
//! of what the queries read, filled by the page once (`Core.place`) and
//! kept in step block by block as a fight, a mechanism or a door changes
//! it (`Place.apply`, `raise`, `setOff`). Blocks are millimetres, seven
//! numbers each (x0 y0 z0 x1 y1 z1 material); answers are metres.

use std::cell::Cell;

/// A block's level when it is no longer there (`Place.GONE`).
pub const GONE: u8 = 4;
/// The index's columns (mm: `Place`'s COL).
pub const COL: f64 = 1000.0;

/// The ground's own grid: a block per cell (`b.ground`).
#[derive(Default)]
pub struct Ground {
    /// Its corner and cell (mm).
    pub x0: f64,
    pub z0: f64,
    pub cell: f64,
    pub w: i32,
    pub d: i32,
    /// Each cell's block, or −1 where a part stands in it.
    pub index: Vec<i32>,
    /// Each cell's top (mm), −∞ for none.
    pub top: Vec<f64>,
}

/// The parts' blocks by 1 m column (`b.cols`).
#[derive(Default)]
pub struct Cols {
    pub x0: i32,
    pub z0: i32,
    pub w: i32,
    pub d: i32,
    /// Where each column's blocks start in `ids` (w × d + 1).
    pub start: Vec<i32>,
    pub ids: Vec<i32>,
    /// Each column's highest top (m), −∞ for none.
    pub top: Vec<f64>,
}

/// (Stuck in walls) `Place.free`'s search: its shell steps and reaches (m),
/// the lifts tried at each level spot and its level directions, the same
/// numbers as place.js.
pub const FREE_STEP: f64 = 0.05;
pub const FREE_NEAR: f64 = 3.0;
pub const FREE_FAR_STEP: f64 = 0.25;
pub const FREE_REACH: f64 = 12.0;
pub const FREE_LIFTS: [f64; 4] = [0.0, 0.1, 0.2, 0.3];
const FREE_S: f64 = 0.7071067811865476;
const FREE_C: f64 = 0.9238795325112867;
const FREE_N: f64 = 0.3826834323650898;
pub const FREE_DIRS: [(f64, f64); 16] = [
    (1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0),
    (FREE_S, FREE_S), (-FREE_S, FREE_S), (-FREE_S, -FREE_S), (FREE_S, -FREE_S),
    (FREE_C, FREE_N), (FREE_N, FREE_C), (-FREE_N, FREE_C), (-FREE_C, FREE_N),
    (-FREE_C, -FREE_N), (-FREE_N, -FREE_C), (FREE_N, -FREE_C), (FREE_C, -FREE_N),
];

/// The place, as its queries read it.
#[derive(Default)]
pub struct Place {
    pub count: usize,
    /// 7 a block (mm).
    pub blocks: Vec<i32>,
    /// Each block's level (0 whole .. [`GONE`]).
    pub level: Vec<u8>,
    /// Each block out of the way (an open door).
    pub off: Vec<u8>,
    /// The field (m): x0 y0 z0 x1 y1 z1.
    pub field: [f64; 6],
    pub ground: Ground,
    pub cols: Cols,
    mark: Vec<Cell<u32>>,
    stamp: Cell<u32>,
}

impl Place {
    /// An empty place for `count` blocks, its ground `gw` × `gd` cells and
    /// its index `cw` × `cd` columns holding `ids` entries: the page fills it.
    pub fn new(count: usize, gw: i32, gd: i32, cw: i32, cd: i32, ids: usize) -> Place {
        let (gn, cn) = ((gw.max(0) * gd.max(0)) as usize, (cw.max(0) * cd.max(0)) as usize);
        Place {
            count,
            blocks: vec![0; 7 * count],
            level: vec![0; count],
            off: vec![0; count],
            field: [0.0; 6],
            ground: Ground { w: gw, d: gd, index: vec![-1; gn], top: vec![f64::NEG_INFINITY; gn], ..Ground::default() },
            cols: Cols { w: cw, d: cd, start: vec![0; cn + 1], ids: vec![0; ids], top: vec![f64::NEG_INFINITY; cn], ..Cols::default() },
            mark: (0..count).map(|_| Cell::new(0)).collect(),
            stamp: Cell::new(0),
        }
    }

    #[inline]
    pub fn lo(&self, id: usize, k: usize) -> f64 {
        f64::from(self.blocks[7 * id + k]) / 1000.0
    }
    #[inline]
    pub fn hi(&self, id: usize, k: usize) -> f64 {
        f64::from(self.blocks[7 * id + 3 + k]) / 1000.0
    }

    /// Calls f(block) for each part block whose column meets the box
    /// [x0, x1] × [z0, z1] (m), each once, skipping gone and open ones;
    /// with `ymin`, not in a column whose highest top is at or under it.
    /// f returning true stops it (and `near` says true).
    pub fn near(&self, x0: f64, z0: f64, x1: f64, z1: f64, ymin: f64, mut f: impl FnMut(usize) -> bool) -> bool {
        let c = &self.cols;
        let s = self.stamp.get().wrapping_add(1);
        self.stamp.set(s);
        let a0 = ((x0 * 1000.0) / COL).floor() as i64 - i64::from(c.x0);
        let a1 = ((x1 * 1000.0) / COL).floor() as i64 - i64::from(c.x0);
        let c0 = ((z0 * 1000.0) / COL).floor() as i64 - i64::from(c.z0);
        let c1 = ((z1 * 1000.0) / COL).floor() as i64 - i64::from(c.z0);
        let (a0, a1) = (a0.max(0), a1.min(i64::from(c.w) - 1));
        let (c0, c1) = (c0.max(0), c1.min(i64::from(c.d) - 1));
        let mut cc = c0;
        while cc <= c1 {
            let mut a = a0;
            while a <= a1 {
                let k = (cc * i64::from(c.w) + a) as usize;
                a += 1;
                if c.top[k] <= ymin {
                    continue;
                }
                for q in c.start[k]..c.start[k + 1] {
                    let id = c.ids[q as usize] as usize;
                    if self.mark[id].get() == s {
                        continue;
                    }
                    self.mark[id].set(s);
                    if self.level[id] >= GONE || self.off[id] != 0 {
                        continue;
                    }
                    if f(id) {
                        return true;
                    }
                }
            }
            cc += 1;
        }
        false
    }

    /// Calls f(block) for each ground column whose cell meets the box (with
    /// `ymin`, not one whose top is at or under it).
    pub fn near_ground(&self, x0: f64, z0: f64, x1: f64, z1: f64, ymin: f64, mut f: impl FnMut(usize) -> bool) -> bool {
        let g = &self.ground;
        let (c, gx0, gz0, lim) = (g.cell / 1000.0, g.x0 / 1000.0, g.z0 / 1000.0, ymin * 1000.0);
        let i0 = (((x0 - gx0) / c).floor() as i64).max(0);
        let i1 = (((x1 - gx0) / c).floor() as i64).min(i64::from(g.w) - 1);
        let j0 = (((z0 - gz0) / c).floor() as i64).max(0);
        let j1 = (((z1 - gz0) / c).floor() as i64).min(i64::from(g.d) - 1);
        let mut j = j0;
        while j <= j1 {
            let mut i = i0;
            while i <= i1 {
                let cell = (j * i64::from(g.w) + i) as usize;
                i += 1;
                let id = g.index[cell];
                if id >= 0 && g.top[cell] > lim && self.level[id as usize] < GONE && f(id as usize) {
                    return true;
                }
            }
            j += 1;
        }
        false
    }

    /// Whether a body's hull (r each side of p, h tall from its feet at p)
    /// meets a block or the field's edge (`Place.hits`).
    pub fn hits(&self, p: [f64; 3], h: f64, r: f64) -> bool {
        let (x0, x1, z0, z1, y0, y1) = (p[0] - r, p[0] + r, p[2] - r, p[2] + r, p[1], p[1] + h);
        let f = &self.field;
        if x0 < f[0] || x1 > f[3] || z0 < f[2] || z1 > f[5] {
            return true;
        }
        let test = |id: usize| x0 < self.hi(id, 0) && x1 > self.lo(id, 0) && y0 < self.hi(id, 1) && y1 > self.lo(id, 1) && z0 < self.hi(id, 2) && z1 > self.lo(id, 2);
        self.near_ground(x0, z0, x1, z1, y0, test) || self.near(x0, z0, x1, z1, y0, test)
    }

    /// The nearest feet to `p` where the hull meets nothing (`Place.free`,
    /// line for line): `p` itself when free; else out in shells to `reach`
    /// m, at each distance straight up, then round about level (FREE_DIRS,
    /// each at FREE_LIFTS), then straight down. None when nothing within
    /// reach is.
    pub fn free(&self, p: [f64; 3], h: f64, r: f64, reach: f64) -> Option<[f64; 3]> {
        if !self.hits(p, h, r) {
            return Some(p);
        }
        let near = (FREE_NEAR / FREE_STEP).round() as i32;
        let far = ((FREE_REACH - FREE_NEAR) / FREE_FAR_STEP).round() as i32;
        for i in 1..=near + far {
            let d = if i <= near { i as f64 * FREE_STEP } else { FREE_NEAR + (i - near) as f64 * FREE_FAR_STEP };
            if d > reach + 1e-9 {
                break;
            }
            let up = [p[0], p[1] + d, p[2]];
            if !self.hits(up, h, r) {
                return Some(up);
            }
            for (dx, dz) in FREE_DIRS {
                for lift in FREE_LIFTS {
                    let q = [p[0] + dx * d, p[1] + lift, p[2] + dz * d];
                    if !self.hits(q, h, r) {
                        return Some(q);
                    }
                }
            }
            let down = [p[0], p[1] - d, p[2]];
            if !self.hits(down, h, r) {
                return Some(down);
            }
        }
        None
    }

    /// The highest top under (x, z) at or under y + reach (`Place.groundAt`).
    pub fn ground_at(&self, x: f64, z: f64, y: f64, reach: f64) -> Option<f64> {
        let mut best: Option<f64> = None;
        let lim = y + reach;
        let mut test = |id: usize| {
            if !(x >= self.lo(id, 0) && x < self.hi(id, 0) && z >= self.lo(id, 2) && z < self.hi(id, 2)) {
                return false;
            }
            let top = self.hi(id, 1);
            if top <= lim + 1e-9 && best.is_none_or(|b| top > b) {
                best = Some(top);
            }
            false
        };
        self.near_ground(x, z, x, z, f64::NEG_INFINITY, &mut test);
        self.near(x, z, x, z, f64::NEG_INFINITY, &mut test);
        best
    }
}
