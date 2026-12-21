//! What of the weather the bots' feet and aim feel (close, not line for
//! line where noted): the sky map (sky.js `map`/`touch`/`topAt`), the rain
//! on the open ground (rain.js `frame`/`footing`/`open`), the wind (gale.js
//! `frame`/`keep`/`at`/`nudge`), from the grid's weather (grid.js: its
//! strength, bearing, gusts and clock). The grid's cells (puddles, blood,
//! oil, snow) are not kept: the host's feet stand on dry, bare ground but
//! for the rain (TODO(6e)).

use crate::net::GridChange;
use clash_core::js::{self, JsF64};
use clash_core::place::Place as Core;

// ---- the sky map (sky.js) ----

const SKY_CELL: f64 = 0.25;
pub const SKY_LOW: f64 = -100.0;
const SKY_TILE: usize = 16; // 4 m per side

// Horizontal footprints stay fixed through damage, lifts and door changes.
// Store the covered texels within each tile, including blocks initially
// gone or open. Height and visibility always come from the live place.
#[derive(Debug, Clone)]
struct Footprint {
    id: u32, // the place uses 32-bit block indices; keep this record at eight bytes
    x0: u8,
    z0: u8,
    x1: u8,
    z1: u8,
}

#[derive(Debug, Clone, Default)]
pub struct Sky {
    pub x0: f64,
    pub z0: f64,
    pub w: usize,
    pub d: usize,
    pub top: Vec<f32>,
    tiles: Vec<Vec<Footprint>>,
}

impl Sky {
    /// Sky.map(built)
    pub fn map(b: &Core) -> Sky {
        let f = b.field;
        let (x0, z0) = (f[0], f[2]);
        let w = js::max(1.0, ((f[3] - f[0]) / SKY_CELL).ceil()) as usize;
        let d = js::max(1.0, ((f[5] - f[2]) / SKY_CELL).ceil()) as usize;
        let stride = w.div_ceil(SKY_TILE);
        let mut tiles = vec![Vec::new(); stride * d.div_ceil(SKY_TILE)];
        // Sky includes soft parts that the place's collision index omits.
        // The same centre-in-block test as sky.js, with exclusive upper bounds.
        let edge = |mm: i32, origin: f64, limit: usize| {
            let at = ((f64::from(mm) / 1000.0 - origin) / SKY_CELL - 0.5).ceil();
            (at as usize).min(limit)
        };
        for (id, block) in b.blocks.chunks_exact(7).enumerate() {
            let (left, right) = (edge(block[0], x0, w), edge(block[3], x0, w));
            let (near, far) = (edge(block[2], z0, d), edge(block[5], z0, d));
            if left >= right || near >= far {
                continue;
            }
            let id = u32::try_from(id).expect("place block index");
            for tz in near / SKY_TILE..far.div_ceil(SKY_TILE) {
                for tx in left / SKY_TILE..right.div_ceil(SKY_TILE) {
                    let (x, z) = (tx * SKY_TILE, tz * SKY_TILE);
                    tiles[tz * stride + tx].push(Footprint {
                        id,
                        x0: left.saturating_sub(x) as u8,
                        z0: near.saturating_sub(z) as u8,
                        x1: (right - x).min(SKY_TILE) as u8,
                        z1: (far - z).min(SKY_TILE) as u8,
                    });
                }
            }
        }
        let mut m = Sky { x0, z0, w, d, top: vec![0.0; w * d], tiles };
        m.fill(b, 0, 0, w, d);
        m
    }
    fn fill(&mut self, b: &Core, i0: usize, j0: usize, i1: usize, j1: usize) {
        let stride = self.w.div_ceil(SKY_TILE);
        for j in j0..j1 {
            self.top[j * self.w + i0..j * self.w + i1].fill(SKY_LOW as f32);
        }
        // A spanning block occurs once per tile, each copy painting only
        // its own texels. The touch halo can cross any number of tiles.
        for tz in j0 / SKY_TILE..j1.div_ceil(SKY_TILE) {
            for tx in i0 / SKY_TILE..i1.div_ceil(SKY_TILE) {
                let (x, z) = (tx * SKY_TILE, tz * SKY_TILE);
                for f in &self.tiles[tz * stride + tx] {
                    let id = f.id as usize;
                    if b.level[id] >= clash_core::place::GONE || b.off[id] != 0 {
                        continue;
                    }
                    let left = i0.max(x + usize::from(f.x0));
                    let right = i1.min(x + usize::from(f.x1));
                    if left >= right {
                        continue;
                    }
                    let near = j0.max(z + usize::from(f.z0));
                    let far = j1.min(z + usize::from(f.z1));
                    let y = (f64::from(b.blocks[7 * id + 4]) / 1000.0) as f32;
                    for j in near..far {
                        for h in &mut self.top[j * self.w + left..j * self.w + right] {
                            if y > *h {
                                *h = y;
                            }
                        }
                    }
                }
            }
        }
    }
    /// Sky.touch(m, built, box [x0, z0, x1, z1]): whether it changed.
    pub fn touch(&mut self, b: &Core, bx: [f64; 4]) -> bool {
        let i0 = 0.max(((bx[0] - self.x0) / SKY_CELL).floor() as i64 - 1);
        let i1 = (self.w as i64 - 1).min(((bx[2] - self.x0) / SKY_CELL).floor() as i64 + 1);
        let j0 = 0.max(((bx[1] - self.z0) / SKY_CELL).floor() as i64 - 1);
        let j1 = (self.d as i64 - 1).min(((bx[3] - self.z0) / SKY_CELL).floor() as i64 + 1);
        if i0 > i1 || j0 > j1 {
            return false;
        }
        // A dirty tile changes only these row spans. Save those texels to
        // detect changes without cloning the entire arena for every tile.
        let width = (i1 - i0 + 1) as usize;
        let stride = self.w;
        let start = |j: i64| j as usize * stride + i0 as usize;
        let mut before = Vec::with_capacity(width * (j1 - j0 + 1) as usize);
        for j in j0..=j1 {
            before.extend_from_slice(&self.top[start(j)..start(j) + width]);
        }
        self.fill(b, i0 as usize, j0 as usize, i1 as usize + 1, j1 as usize + 1);
        (j0..=j1).zip(before.chunks_exact(width)).any(|(j, row)| row != &self.top[start(j)..start(j) + width])
    }
    /// Sky.topAt(m, x, z)
    pub fn top_at(&self, x: f64, z: f64) -> f64 {
        let i = ((x - self.x0) / SKY_CELL).floor();
        let j = ((z - self.z0) / SKY_CELL).floor();
        if i < 0.0 || j < 0.0 || i >= self.w as f64 || j >= self.d as f64 {
            SKY_LOW
        } else {
            f64::from(self.top[j as usize * self.w + i as usize])
        }
    }
    /// Rain.open(map, p)
    pub fn open(m: Option<&Sky>, p: [f64; 3]) -> bool {
        m.is_none_or(|m| m.top_at(p[0], p[2]) <= p[1] + 0.05)
    }
}

#[test]
fn sky_touch_matches_a_full_rebuild_at_the_edge_and_across_rows() {
    let mut b = Core::new(2, 0, 0, 0, 0, 0);
    b.field = [-4.0, -1.0, -3.0, 4.0, 8.0, 3.0];
    b.blocks.copy_from_slice(&[-4000, 0, -3000, 4000, 100, 3000, 0, 3100, 2500, 1500, 4000, 3000, 3000, 0]);
    let mut m = Sky::map(&b);
    let edge = [3.1, 1.5, 4.0, 3.0];
    assert!(!m.touch(&b, edge));
    b.off[1] = 1;
    assert!(m.touch(&b, edge));
    assert_eq!(m.top, Sky::map(&b).top);
    assert!(!m.touch(&b, edge));
    b.off[1] = 0;
    assert!(m.touch(&b, edge));
    assert_eq!(m.top, Sky::map(&b).top);
    assert!(!m.touch(&b, [10.0, 10.0, 11.0, 11.0]));
}

#[test]
fn sky_touch_clips_to_the_requested_halo_across_tiles() {
    let mut b = Core::new(1, 0, 0, 0, 0, 0);
    b.field = [-4.0, -1.0, -4.0, 4.0, 8.0, 4.0];
    b.blocks.copy_from_slice(&[-4000, 0, -4000, 4000, 1000, 4000, 0]);
    let mut m = Sky::map(&b);
    b.blocks[4] = 2000;
    // A point centred on the first texel of a tile also refreshes its
    // neighbours across both seams. The rest wait for their own touch.
    assert!(m.touch(&b, [0.125; 4]));
    for z in 0..m.d {
        for x in 0..m.w {
            let changed = (15..=17).contains(&x) && (15..=17).contains(&z);
            assert_eq!(m.top[z * m.w + x], if changed { 2.0 } else { 1.0 });
        }
    }
    assert!(m.touch(&b, [-4.0, -4.0, 4.0, 4.0]));
    assert_eq!(m.top, Sky::map(&b).top);
}

#[test]
fn sky_tiles_match_cell_centres_across_damage_and_lifts() {
    // Scan every block for every texel, independently of the tile index.
    fn reference(b: &Core, m: &Sky) -> Vec<f32> {
        let mut top = Vec::new();
        for j in 0..m.d {
            for i in 0..m.w {
                let x = (m.x0 + (i as f64 + 0.5) * SKY_CELL) * 1000.0;
                let z = (m.z0 + (j as f64 + 0.5) * SKY_CELL) * 1000.0;
                let mut h = SKY_LOW as f32;
                for (id, a) in b.blocks.chunks_exact(7).enumerate() {
                    if b.off[id] == 0 && b.level[id] < clash_core::place::GONE
                        && f64::from(a[0]) <= x && x < f64::from(a[3])
                        && f64::from(a[2]) <= z && z < f64::from(a[5])
                    {
                        h = h.max((f64::from(a[4]) / 1000.0) as f32);
                    }
                }
                top.push(h);
            }
        }
        top
    }
    let mut b = Core::new(5, 0, 0, 0, 0, 0);
    b.field = [-5.0, -1.0, -4.0, 5.25, 10.0, 4.5];
    b.blocks.copy_from_slice(&[
        -6000, -100, -6000, 6000, 0, 6000, 0, // ground spans the field
        -4875, 1500, -125, 5125, 2000, 125, 0, // end faces through texel centres
        -2000, 3000, -2500, 3500, 4500, 4100, 0, // initially gone
        -1100, 5000, -200, -800, 6000, 200, 0, // open at four tiles' corner
        -1000, 0, 0, -900, 9000, 100, 0, // no texel centres
    ]);
    b.level[2] = clash_core::place::GONE;
    b.off[3] = 1;
    let mut m = Sky::map(&b);
    assert_eq!(m.top, reference(&b, &m));
    for (id, off, level, height) in [
        (3, 0, 0, 6000),
        (2, 0, 0, 4500),
        (1, 0, 0, 8000),
        (1, 0, 0, 1500),
        (2, 0, clash_core::place::GONE, 4500),
        (3, 1, 0, 6000),
    ] {
        b.off[id] = off;
        b.level[id] = level;
        let a = &mut b.blocks[7 * id..];
        a[4] = height;
        let bx = [a[0], a[2], a[3], a[5]].map(|v| f64::from(v) / 1000.0);
        let expected = reference(&b, &m);
        let changed = m.top != expected;
        assert_eq!(m.touch(&b, bx), changed);
        assert_eq!(m.top, expected);
        assert!(!m.touch(&b, bx));
    }
}

// ---- the grid's weather (grid.js: load, change, clock) ----

#[derive(Debug, Clone, Default)]
pub struct GridWeather {
    pub loaded: bool,
    pub step: i64,
    pub rain: i64,
    pub wind: i64,
    pub wind_dir: i64,
    pub gust: i64,
    pub fog: i64,
    /// the server's step and when it was heard (Grid.clock)
    pub server: Option<(i64, f64)>,
    pub pending: Vec<GridChange>,
}

const STEP_MS: f64 = 50.0;

impl GridWeather {
    pub fn load(&mut self, g: &crate::net::Grid) {
        self.loaded = true;
        self.step = g.step;
        self.rain = g.rain.clamp(0, 1000);
        self.wind = g.wind.clamp(0, 1000);
        self.wind_dir = g.wind_dir % 360;
        self.gust = g.gust.clamp(0, 1000);
        self.fog = g.fog.clamp(0, 1000);
        self.pending.clear();
        for c in &g.changes {
            self.change(c.clone());
        }
    }
    pub fn change(&mut self, c: GridChange) {
        if !self.loaded {
            return;
        }
        let step = match &c {
            GridChange::Rain { step, .. } | GridChange::Wind { step, .. } | GridChange::Fog { step, .. } => *step,
            _ => return,
        };
        if step <= self.step {
            return;
        }
        self.pending.push(c);
    }
    /// Grid.timeOf(G, now): s, or None.
    pub fn time_of(&self, now: f64) -> Option<f64> {
        self.server.map(|(s, at)| (s as f64 + (now - at) / STEP_MS) * (STEP_MS / 1000.0))
    }
    /// The grid stepped on to the server's clock (close: only its weather).
    pub fn run(&mut self, now: f64) {
        let Some(t) = self.time_of(now) else { return };
        let to = (t * 1000.0 / STEP_MS).floor() as i64;
        if to <= self.step {
            return;
        }
        self.step = to;
        let mut left = Vec::new();
        for c in std::mem::take(&mut self.pending) {
            match c {
                GridChange::Rain { step, pm } if step <= to => self.rain = pm.clamp(0, 1000),
                GridChange::Fog { step, pm } if step <= to => self.fog = pm.clamp(0, 1000),
                GridChange::Wind { step, pm, dir, gust } if step <= to => {
                    self.wind = pm.clamp(0, 1000);
                    self.wind_dir = ((dir % 360) + 360) % 360;
                    self.gust = gust.clamp(0, 1000);
                }
                c => left.push(c),
            }
        }
        self.pending = left;
    }
}

// ---- the rain on the ground (rain.js) ----

#[derive(Debug, Clone, Default)]
pub struct Rain {
    pub pm: f64,
    pub share: f64,
    pub ground: f64,
}

const RAIN_EASE_S: f64 = 3.0;
const GROUND_WET_S: f64 = 25.0;
const GROUND_DRY_S: f64 = 240.0;
const DAMP_SLOW: f64 = 4.0;

impl Rain {
    /// Rain.frame(R, pm, dt, damp)
    pub fn frame(&mut self, pm: f64, dt: f64, damp: f64) {
        let t = js::max(0.0, js::min(0.25, if dt.is_nan() { 0.0 } else { dt }));
        self.pm = js::max(0.0, js::min(1000.0, pm));
        let want = self.pm / 1000.0;
        self.share += (want - self.share) * js::min(1.0, t / RAIN_EASE_S);
        if (want - self.share).abs() < 1e-3 {
            self.share = want;
        }
        if self.share > 0.01 {
            self.ground = js::min(1.0, self.ground + (t * (0.3 + self.share)) / GROUND_WET_S);
        } else if self.ground < damp {
            self.ground = js::min(damp, self.ground + t / (GROUND_WET_S * DAMP_SLOW));
        } else {
            self.ground = js::max(js::max(0.0, damp), self.ground - t / GROUND_DRY_S);
        }
    }
    /// Rain.footing(R, pattern, open)
    pub fn footing(&self, pattern: &str, open: bool) -> f64 {
        let slick = match pattern {
            "flag" | "cobble" | "ashlar" | "rock" | "grain" | "iron" | "ice" => 1.0,
            "earth" | "grass" => 0.5,
            _ => 0.0,
        };
        if open && self.ground > 0.0 { self.ground * slick } else { 0.0 }
    }
}

// ---- the wind (gale.js) ----

#[derive(Debug, Clone, Copy)]
pub struct GaleKnobs {
    pub speed: f64,
    pub nudge_at: f64,
    pub nudge: f64,
}

impl Default for GaleKnobs {
    fn default() -> Self {
        GaleKnobs { speed: 14.0, nudge_at: 11.0, nudge: 0.04 }
    }
}

impl GaleKnobs {
    pub fn knob(&mut self, key: &str, v: f64) -> bool {
        match key {
            "gale.speed_mm_s" => self.speed = js::max(0.0, v / 1e6),
            "gale.nudge_mm_s" => self.nudge_at = js::max(0.0, v / 1e6),
            "gale.nudge_pm" => self.nudge = js::max(0.0, js::min(1.0, v / 1e6)),
            "gale.mask_pm" => {}
            _ => return false,
        }
        true
    }
}

#[derive(Debug, Clone)]
pub struct Gale {
    pub pm: f64,
    pub share: f64,
    pub gust_pm: f64,
    pub angle: f64,
    pub bearing: f64,
    pub gust: f64,
    pub v: [f64; 2],
    pub speed: f64,
    pub dir: [f64; 2],
    pub t: f64,
}

impl Default for Gale {
    fn default() -> Self {
        Gale { pm: 0.0, share: 0.0, gust_pm: 0.0, angle: 0.0, bearing: 0.0, gust: 1.0, v: [0.0; 2], speed: 0.0, dir: [1.0, 0.0], t: 0.0 }
    }
}

const EASE_S: f64 = 3.0;
const KNOT_S: f64 = 1.7;
const LULL: f64 = 0.4;
const RISE: f64 = 0.8;
const WANDER: f64 = 0.3;
const WANDER_S: f64 = 47.0;
const SWING: f64 = 0.12;
const LOOKS: [f64; 6] = [0.4, 0.9, 1.6, 2.6, 4.0, 6.0];
const LEE: f64 = 6.0;
const ROOF_KEEP: f64 = 0.12;
const ROOF_OVER: f64 = 0.3;
const REF_KG: f64 = 76.7;

fn mix(h: u32, v: u32) -> u32 {
    let mut x = h ^ v.wrapping_mul(0x9e37_79b1);
    x = (x ^ (x >> 15)).wrapping_mul(0x85eb_ca6b);
    x ^ (x >> 13)
}
fn draw(n: f64, seed: u32) -> f64 {
    // mix(seed, n | 0) / 2^32 (n | 0: ToInt32)
    let n = (n as i64) as i32 as u32;
    f64::from(mix(seed, n)) / 4_294_967_296.0
}
fn smooth(x: f64, seed: u32) -> f64 {
    let n = x.floor();
    let f = x - n;
    let s = f * f * (3.0 - 2.0 * f);
    draw(n, seed) * (1.0 - s) + draw(n + 1.0, seed) * s
}
/// Gale.gustAt(t, gust)
pub fn gust_at(t: f64, gust: f64) -> f64 {
    if !t.is_finite() {
        return 1.0;
    }
    let g = js::max(0.0, js::min(1.0, gust));
    let big = smooth(t / KNOT_S, 0x6a57);
    let flutter = smooth(t / (KNOT_S * 0.27), 0x1f3b) - 0.5;
    js::max(0.2, 1.0 + g * (-LULL + (LULL + RISE) * big * big + 0.25 * flutter))
}

impl Gale {
    /// Gale.frame(W, wind, t, dt, k)
    pub fn frame(&mut self, wind: Option<(i64, i64, i64)>, t: Option<f64>, dt: f64, k: &GaleKnobs) {
        let d = js::max(0.0, js::min(0.25, if dt.is_nan() { 0.0 } else { dt }));
        let (pm, dir, gust) = wind.unwrap_or((0, 0, 0));
        self.pm = pm.clamp(0, 1000) as f64;
        self.gust_pm = gust.clamp(0, 1000) as f64;
        let want = self.pm / 1000.0;
        let toward = (dir as f64 * std::f64::consts::PI) / 180.0;
        self.share += (want - self.share) * js::min(1.0, d / EASE_S);
        if (want - self.share).abs() < 1e-3 {
            self.share = want;
        }
        let turn = toward - self.angle;
        let turn = js::sin(turn).jatan2(js::cos(turn));
        self.angle = if self.share > 0.002 { self.angle + turn * js::min(1.0, d / EASE_S) } else { toward };
        self.t = match t {
            Some(t) if t.is_finite() => t,
            _ => self.t + d,
        };
        self.gust = gust_at(self.t, self.gust_pm / 1000.0);
        self.bearing = self.angle + WANDER * (smooth(self.t / WANDER_S, 0x2c11) * 2.0 - 1.0) + SWING * (self.gust - 1.0);
        self.dir = [js::cos(self.bearing), js::sin(self.bearing)];
        self.speed = self.share * k.speed * self.gust;
        self.v = [self.dir[0] * self.speed, self.dir[1] * self.speed];
    }
    /// Gale.keep(W, map, p)
    pub fn keep(&self, map: Option<&Sky>, p: [f64; 3]) -> f64 {
        let Some(map) = map else { return 1.0 };
        if !(self.speed > 0.0) {
            return 1.0;
        }
        let own = map.top_at(p[0], p[2]);
        let kept = if own > p[1] + ROOF_OVER { ROOF_KEEP } else { 1.0 };
        let mut lee: f64 = 0.0;
        for d in LOOKS {
            let top = map.top_at(p[0] - self.dir[0] * d, p[2] - self.dir[1] * d);
            let h = top - p[1];
            if h > 0.05 {
                lee = js::max(lee, js::max(0.0, js::min(1.0, 1.0 - d / (LEE * h))));
            }
        }
        kept * (1.0 - 0.9 * lee)
    }
    /// Gale.at(W, map, p)
    pub fn at(&self, map: Option<&Sky>, p: [f64; 3]) -> [f64; 3] {
        if !(self.speed > 0.0) {
            return [0.0; 3];
        }
        let k = self.keep(map, p);
        [self.v[0] * k, 0.0, self.v[1] * k]
    }
    /// Gale.nudge(W, map, p, kg, k): None for none.
    pub fn nudge(&self, map: Option<&Sky>, p: [f64; 3], kg: f64, k: &GaleKnobs) -> Option<[f64; 2]> {
        if !(self.speed > k.nudge_at) || !(k.nudge > 0.0) {
            return None;
        }
        let chest = [p[0], p[1] + 1.2, p[2]];
        let sp = self.speed * self.keep(map, chest);
        if sp <= k.nudge_at {
            return Some([0.0, 0.0]);
        }
        let light = js::max(0.5, js::min(2.5, REF_KG / js::max(5.0, if kg > 0.0 { kg } else { REF_KG })));
        let v = (sp - k.nudge_at) * k.nudge * light;
        Some([self.dir[0] * v, self.dir[1] * v])
    }
}
