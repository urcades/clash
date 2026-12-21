//! A blade's contact with a placed body (`game/client/cut.js`'s contact
//! test and `bout.js`'s `firstTouch`, the bodies' part): the body's voxels
//! as placed this frame ([`Body`], the page's `Cut.place` copied in), a
//! weapon's reach ([`Reach`]: the sword's sphere or a box profile, the
//! server's `meetings_in`), and where between two frames' blades it first
//! touches.
//!
//! Line for line the page's, with its numbers (see `js`).

use crate::js;

/// Most steps between two blade positions in a frame (`MAX_SUBSTEPS`).
pub const MAX_SUBSTEPS: f64 = 32.0;
/// The step `nearby` measures a path in (`PATH_STEP`, metres).
pub const PATH_STEP: f64 = 0.05;

pub type V3 = [f64; 3];

/// A blade: base and tip, world metres.
#[derive(Clone, Copy, Debug)]
pub struct Blade {
    pub base: V3,
    pub tip: V3,
}

/// A placed body (`Cut.rigid` placed by `Cut.place`): its voxels' centres
/// (world, f32 as the page keeps them), each voxel's bone, and each bone's
/// axes (9 a bone: its x, y and z in world).
#[derive(Clone, Debug, Default)]
pub struct Body {
    pub count: usize,
    pub bone: Vec<u16>,
    pub world: Vec<f32>,
    pub axes: Vec<f64>,
}

#[derive(Clone, Copy, Debug)]
pub struct Zone {
    pub from_mm: f64,
    pub to_mm: f64,
    /// The grown cube's half size (metres).
    pub g: f64,
    /// Piercing or pointed.
    pub point: bool,
}

/// A box profile (`Cut.reach` of a row other than the sword's).
#[derive(Clone, Debug)]
pub struct Profile {
    pub thrust: bool,
    pub length_mm: f64,
    pub zones: Vec<Zone>,
    pub grow: f64,
    pub max: f64,
    pub step: f64,
}

/// A reach: the sword's contact distance, or a box profile.
#[derive(Clone, Debug)]
pub enum Reach {
    Sphere(f64),
    Box(Profile),
}

impl Reach {
    /// The largest distance (`most`).
    pub fn most(&self) -> f64 {
        match self {
            Reach::Sphere(r) => *r,
            Reach::Box(p) => p.max,
        }
    }
    /// The longest step between two tests (`least`).
    pub fn least(&self) -> f64 {
        match self {
            Reach::Sphere(r) => *r,
            Reach::Box(p) => p.step,
        }
    }
}

#[inline]
fn mix(a: V3, b: V3, f: f64) -> V3 {
    [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
}
#[inline]
fn dist(a: V3, b: V3) -> f64 {
    js::hypot3(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/// How many even steps take the blade from `from` to `to` with neither end
/// moving more than `step` (`steps`; NaN as the page's).
pub fn steps(from: &Blade, to: &Blade, step: f64) -> f64 {
    js::min(MAX_SUBSTEPS, js::max(1.0, (js::max(dist(from.base, to.base), dist(from.tip, to.tip)) / js::max(step, 1e-6)).ceil()))
}

/// Whether the segment a→b comes within `reach` of any of the first
/// `count` points of `world` (`near`).
pub fn near(a: V3, b: V3, world: &[f32], count: usize, reach: f64) -> bool {
    let (dx, dy, dz) = (b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let (len2, r2) = (dx * dx + dy * dy + dz * dz, reach * reach);
    let (x0, x1) = (js::min(a[0], b[0]) - reach, js::max(a[0], b[0]) + reach);
    let (y0, y1) = (js::min(a[1], b[1]) - reach, js::max(a[1], b[1]) + reach);
    let (z0, z1) = (js::min(a[2], b[2]) - reach, js::max(a[2], b[2]) + reach);
    for i in 0..count {
        let (px, py, pz) = (world[3 * i] as f64, world[3 * i + 1] as f64, world[3 * i + 2] as f64);
        if px < x0 || px > x1 || py < y0 || py > y1 || pz < z0 || pz > z1 {
            continue;
        }
        let (qx, qy, qz) = (px - a[0], py - a[1], pz - a[2]);
        let mut t = if len2 > 0.0 { (qx * dx + qy * dy + qz * dz) / len2 } else { 0.0 };
        t = if t < 0.0 {
            0.0
        } else if t > 1.0 {
            1.0
        } else {
            t
        };
        let (ex, ey, ez) = (qx - t * dx, qy - t * dy, qz - t * dz);
        if ex * ex + ey * ey + ez * ez < r2 {
            return true;
        }
    }
    false
}

fn zone_index_at(p: &Profile, mm: f64) -> i32 {
    let z = &p.zones;
    for (i, q) in z.iter().enumerate() {
        if q.from_mm <= mm && mm < q.to_mm {
            return i as i32;
        }
    }
    if mm == z[z.len() - 1].to_mm { z.len() as i32 - 1 } else { -1 }
}

/// The part (t0, t1) of a + t (b − a), t in 0..1, inside the cube [−g, g]³
/// (`clip`, the slab method), or None.
fn clip(a: V3, b: V3, g: f64) -> Option<(f64, f64)> {
    let (mut t0, mut t1) = (0.0, 1.0);
    for i in 0..3 {
        let d = b[i] - a[i];
        if d == 0.0 {
            if a[i] < -g || a[i] > g {
                return None;
            }
        } else {
            let (u, w) = ((-g - a[i]) / d, (g - a[i]) / d);
            t0 = js::max(t0, js::min(u, w));
            t1 = js::min(t1, js::max(u, w));
            if t0 > t1 {
                return None;
            }
        }
    }
    Some((t0, t1))
}

fn origin_dist2(a: V3, b: V3) -> f64 {
    let (dx, dy, dz) = (b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let len2 = dx * dx + dy * dy + dz * dz;
    let mut t = if len2 > 0.0 { -(a[0] * dx + a[1] * dy + a[2] * dz) / len2 } else { 0.0 };
    t = if t < 0.0 {
        0.0
    } else if t > 1.0 {
        1.0
    } else {
        t
    };
    let (ex, ey, ez) = (a[0] + t * dx, a[1] + t * dy, a[2] + t * dz);
    ex * ex + ey * ey + ez * ez
}

/// Which zone of `p` meets the voxel centred at c (its bone's axes from
/// `axes`, or the world's), the weapon lying a→b: its index, −1 for none
/// (`meetZone`).
fn meet_zone(a: V3, b: V3, c: V3, axes: Option<&[f64]>, p: &Profile, thrust: bool) -> i32 {
    let (px, py, pz, qx, qy, qz) = (a[0] - c[0], a[1] - c[1], a[2] - c[2], b[0] - c[0], b[1] - c[1], b[2] - c[2]);
    let (mut la, mut lb) = ([0.0; 3], [0.0; 3]);
    match axes {
        Some(ax) => {
            for k in 0..3 {
                let (x, y, z) = (ax[3 * k], ax[3 * k + 1], ax[3 * k + 2]);
                la[k] = x * px + y * py + z * pz;
                lb[k] = x * qx + y * qy + z * qz;
            }
        }
        None => {
            la = [px, py, pz];
            lb = [qx, qy, qz];
        }
    }
    let Some(mut cl) = clip(la, lb, p.grow) else { return -1 };
    let along = |t: f64| js::round(t * p.length_mm);
    let mut zi = zone_index_at(p, along((cl.0 + cl.1) / 2.0));
    if zi < 0 {
        return -1;
    }
    let mut g = p.zones[zi as usize].g;
    if g < p.grow {
        let Some(c2) = clip(la, lb, g) else { return -1 };
        cl = c2;
        let other = zone_index_at(p, along((cl.0 + cl.1) / 2.0));
        if other >= 0 && other != zi {
            zi = other;
            g = p.zones[zi as usize].g;
            if clip(la, lb, g).is_none() {
                return -1;
            }
        }
    }
    if thrust && p.zones[zi as usize].point && origin_dist2(la, lb) > g * g {
        return -1;
    }
    zi
}

/// What the blade moving along `samples` meets of the body (`Cut.preview`):
/// the voxels met, in the order met (nearest the blade first within a
/// step), at most `cap`; the first; where along the samples it first met
/// (k − 1 + i/s; Infinity for none). `thrust` per sample (the blade's own,
/// else the reach's).
pub struct Preview {
    pub hits: Vec<u32>,
    pub first: i64,
    pub first_at: f64,
}
pub fn preview(samples: &[Blade], body: &Body, reach: &Reach, cap: usize, thrust: &[bool]) -> Preview {
    let n = body.count;
    let world = &body.world;
    if samples.is_empty() || n == 0 || cap == 0 {
        return Preview { hits: vec![], first: -1, first_at: f64::INFINITY };
    }
    let mut met = vec![false; n];
    let mut near2 = vec![0.0f64; n];
    let (boxed, r2, grow) = match reach {
        Reach::Sphere(r) => (None, r * r, *r),
        Reach::Box(p) => (Some(p), p.max * p.max, p.max),
    };
    let axes = if boxed.is_some() && !body.axes.is_empty() && !body.bone.is_empty() { Some(&body.axes) } else { None };
    let mut hits: Vec<u32> = vec![];
    let mut now: Vec<usize> = vec![];
    let w = |i: usize, k: usize| world[3 * i + k] as f64;
    let mut test = |a: V3, b: V3, cand: &[usize], th: bool, hits: &mut Vec<u32>, met: &mut Vec<bool>| {
        let (dx, dy, dz) = (b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        let len2 = dx * dx + dy * dy + dz * dz;
        now.clear();
        for &i in cand {
            if met[i] {
                continue;
            }
            let (qx, qy, qz) = (w(i, 0) - a[0], w(i, 1) - a[1], w(i, 2) - a[2]);
            let mut t = if len2 > 0.0 { (qx * dx + qy * dy + qz * dz) / len2 } else { 0.0 };
            t = if t < 0.0 { 0.0 } else if t > 1.0 { 1.0 } else { t };
            let (ex, ey, ez) = (qx - t * dx, qy - t * dy, qz - t * dz);
            let d2 = ex * ex + ey * ey + ez * ez;
            if !(d2 < r2) {
                continue;
            }
            if let Some(p) = boxed {
                let ax = axes.map(|ax| &ax[9 * body.bone[i] as usize..9 * body.bone[i] as usize + 9]);
                if meet_zone(a, b, [w(i, 0), w(i, 1), w(i, 2)], ax, p, th) < 0 {
                    continue;
                }
            }
            met[i] = true;
            near2[i] = d2;
            now.push(i);
        }
        if now.len() > 1 {
            now.sort_by(|&p, &q| near2[p].partial_cmp(&near2[q]).unwrap_or(std::cmp::Ordering::Equal).then(p.cmp(&q)));
        }
        for &i in now.iter() {
            hits.push(i as u32);
        }
    };
    let gather = |from: &Blade, to: &Blade, met: &Vec<bool>| -> Vec<usize> {
        let (mut x0, mut y0, mut z0, mut x1, mut y1, mut z1) = (f64::INFINITY, f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
        for p in [from.base, from.tip, to.base, to.tip] {
            x0 = x0.min(p[0]);
            x1 = x1.max(p[0]);
            y0 = y0.min(p[1]);
            y1 = y1.max(p[1]);
            z0 = z0.min(p[2]);
            z1 = z1.max(p[2]);
        }
        let (x0, y0, z0, x1, y1, z1) = (x0 - grow, y0 - grow, z0 - grow, x1 + grow, y1 + grow, z1 + grow);
        (0..n).filter(|&i| {
            let (x, y, z) = (w(i, 0), w(i, 1), w(i, 2));
            x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 && !met[i]
        }).collect()
    };
    let th = |k: usize| thrust.get(k).copied().unwrap_or(false);
    let c0 = gather(&samples[0], &samples[0], &met);
    test(samples[0].base, samples[0].tip, &c0, th(0), &mut hits, &mut met);
    let mut first_at = if hits.is_empty() { f64::INFINITY } else { 0.0 };
    let mut k = 1;
    while k < samples.len() && hits.len() < cap {
        let (from, to) = (&samples[k - 1], &samples[k]);
        let cand = gather(from, to, &met);
        if !cand.is_empty() {
            let st = steps(from, to, reach.least());
            let mut i = 1.0;
            while i <= st && hits.len() < cap {
                test(mix(from.base, to.base, i / st), mix(from.tip, to.tip, i / st), &cand, th(k), &mut hits, &mut met);
                if first_at == f64::INFINITY && !hits.is_empty() {
                    first_at = (k - 1) as f64 + i / st;
                }
                i += 1.0;
            }
        }
        k += 1;
    }
    hits.truncate(cap);
    let first = hits.first().map_or(-1, |&h| h as i64);
    Preview { hits, first, first_at }
}

/// Whether the segment a→b meets any of the body's voxels by box profile
/// `p` (`nearBox`).
pub fn near_box(a: V3, b: V3, body: &Body, p: &Profile, thrust: bool) -> bool {
    near_box_range(a, b, body, p, thrust, 0..body.count)
}

fn near_box_range(a: V3, b: V3, body: &Body, p: &Profile, thrust: bool, cells: std::ops::Range<usize>) -> bool {
    let reach = p.max;
    let r2 = reach * reach;
    let (dx, dy, dz) = (b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let len2 = dx * dx + dy * dy + dz * dz;
    let (x0, x1) = (js::min(a[0], b[0]) - reach, js::max(a[0], b[0]) + reach);
    let (y0, y1) = (js::min(a[1], b[1]) - reach, js::max(a[1], b[1]) + reach);
    let (z0, z1) = (js::min(a[2], b[2]) - reach, js::max(a[2], b[2]) + reach);
    let world = &body.world;
    for i in cells {
        let (px, py, pz) = (world[3 * i] as f64, world[3 * i + 1] as f64, world[3 * i + 2] as f64);
        if px < x0 || px > x1 || py < y0 || py > y1 || pz < z0 || pz > z1 {
            continue;
        }
        let (qx, qy, qz) = (px - a[0], py - a[1], pz - a[2]);
        let mut t = if len2 > 0.0 { (qx * dx + qy * dy + qz * dz) / len2 } else { 0.0 };
        t = if t < 0.0 {
            0.0
        } else if t > 1.0 {
            1.0
        } else {
            t
        };
        let (ex, ey, ez) = (qx - t * dx, qy - t * dy, qz - t * dz);
        if ex * ex + ey * ey + ez * ez > r2 {
            continue;
        }
        let ax = 9 * body.bone[i] as usize;
        let axes = body.axes.get(ax..ax + 9);
        if meet_zone(a, b, [px, py, pz], axes, p, thrust) >= 0 {
            return true;
        }
    }
    false
}

/// Whether the segment a→b meets the body by `reach` (`nearR`).
pub fn near_r(a: V3, b: V3, body: &Body, reach: &Reach, thrust: bool) -> bool {
    match reach {
        Reach::Sphere(r) => near(a, b, &body.world, body.count, *r),
        Reach::Box(p) => near_box(a, b, body, p, thrust),
    }
}

/// The first point between `from` and `to` (a fraction, 0..1] at which the
/// blade touches the body, −1 for none; with no `from`, `to` alone: 1 or −1
/// (`Cut.firstTouch`).
pub fn first_touch(from: Option<&Blade>, to: &Blade, body: &Body, reach: &Reach, thrust: bool) -> f64 {
    let Some(from) = from else {
        return if near_r(to.base, to.tip, body, reach, thrust) { 1.0 } else { -1.0 };
    };
    swept_touch(from, to, reach, |a, b| near_r(a, b, body, reach, thrust))
}

fn swept_touch(from: &Blade, to: &Blade, reach: &Reach, near: impl Fn(V3, V3) -> bool) -> f64 {
    let n = steps(from, to, reach.least());
    let mut i = 1.0;
    while i <= n {
        let f = i / n;
        if near(mix(from.base, to.base, f), mix(from.tip, to.tip, f)) {
            return f;
        }
        i += 1.0;
    }
    -1.0
}

/// Contiguous ranges keep the original cell order. Split at bone boundaries
/// while the voxels of a limb are adjacent, and bound long runs in smaller
/// pieces. A changed body can have cells appended in any order.
struct Region {
    cells: std::ops::Range<usize>,
    lo: V3,
    hi: V3,
}

/// Local to one flight against one immutable placement. Build only for a
/// fighter whose sphere the missile actually enters.
pub(crate) struct FlightIndex<'a> {
    body: &'a Body,
    regions: Vec<Region>,
}

impl<'a> FlightIndex<'a> {
    pub(crate) fn new(body: &'a Body) -> Self {
        const BLOCK: usize = 96;
        let mut regions = Vec::with_capacity(body.count.div_ceil(BLOCK) + body.axes.len() / 9);
        let mut start = 0;
        while start < body.count {
            let mut end = (start + BLOCK).min(body.count);
            // Bound fragmentation even for a body with interleaved bones.
            if regions.len() < body.count / 32 && body.bone.len() >= body.count {
                let bone = body.bone[start];
                if let Some(len) = body.bone[start..end].iter().position(|&b| b != bone) {
                    end = start + len;
                }
            }
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for xyz in body.world[3 * start..3 * end].chunks_exact(3) {
                for k in 0..3 {
                    let v = f64::from(xyz[k]);
                    if v.is_nan() {
                        lo[k] = f64::NEG_INFINITY;
                        hi[k] = f64::INFINITY;
                    }
                    if v < lo[k] { lo[k] = v; }
                    if v > hi[k] { hi[k] = v; }
                }
            }
            regions.push(Region { cells: start..end, lo, hi });
            start = end;
        }
        Self { body, regions }
    }

    pub(crate) fn first_touch(&self, from: &Blade, to: &Blade, reach: &Reach) -> f64 {
        let body = self.body;
        swept_touch(from, to, reach, |a, b| {
            // Apply exactly the near / near_box coordinate test to the
            // region at this substep. An equal bound still needs testing.
            let r = reach.most();
            let lo = [0, 1, 2].map(|k| js::min(a[k], b[k]) - r);
            let hi = [0, 1, 2].map(|k| js::max(a[k], b[k]) + r);
            self.regions.iter().any(|region| {
                if (0..3).any(|k| region.hi[k] < lo[k] || region.lo[k] > hi[k]) {
                    return false;
                }
                let cells = region.cells.clone();
                match reach {
                    Reach::Sphere(r) => near(a, b, &body.world[3 * cells.start..], cells.len(), *r),
                    Reach::Box(p) => near_box_range(a, b, body, p, true, cells),
                }
            })
        })
    }
}

fn segment_distance(a: V3, b: V3, p: V3) -> f64 {
    let (dx, dy, dz) = (b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    let len2 = dx * dx + dy * dy + dz * dz;
    let (qx, qy, qz) = (p[0] - a[0], p[1] - a[1], p[2] - a[2]);
    let mut t = if len2 > 0.0 { (qx * dx + qy * dy + qz * dz) / len2 } else { 0.0 };
    t = if t < 0.0 {
        0.0
    } else if t > 1.0 {
        1.0
    } else {
        t
    };
    js::hypot3(qx - t * dx, qy - t * dy, qz - t * dz)
}

/// The least distance from the blade moving along `samples` to `point`
/// (`pathDistance`).
pub fn path_distance(samples: &[Blade], point: V3) -> f64 {
    if samples.is_empty() {
        return f64::INFINITY;
    }
    let mut best = segment_distance(samples[0].base, samples[0].tip, point);
    for k in 1..samples.len() {
        let (from, to) = (&samples[k - 1], &samples[k]);
        let s = steps(from, to, PATH_STEP);
        let mut i = 1.0;
        while i <= s {
            best = js::min(best, segment_distance(mix(from.base, to.base, i / s), mix(from.tip, to.tip, i / s), point));
            i += 1.0;
        }
    }
    best
}

/// Whether a body's bounding sphere (centre, radius) is near the blade
/// moving along `samples` by `reach` (`nearby`'s test of one body).
pub fn is_near(samples: &[Blade], centre: V3, radius: f64, reach: &Reach) -> bool {
    let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for s in samples {
        for p in [s.base, s.tip] {
            for k in 0..3 {
                if p[k] < lo[k] {
                    lo[k] = p[k];
                }
                if p[k] > hi[k] {
                    hi[k] = p[k];
                }
            }
        }
    }
    let c = centre;
    let g = radius + reach.most();
    if c[0] < lo[0] - g || c[0] > hi[0] + g || c[1] < lo[1] - g || c[1] > hi[1] + g || c[2] < lo[2] - g || c[2] > hi[2] + g {
        return false;
    }
    path_distance(samples, centre) - radius < reach.most()
}

// ---- held weapons met (`bout.js`'s weaponTouch) ----

/// A stretch of a weapon (`solidZones`' or a solid's): from..to along it
/// (fractions) and its half thickness (metres).
#[derive(Clone, Copy, Debug)]
pub struct SZone {
    pub from: f64,
    pub to: f64,
    pub half: f64,
}

/// A held weapon as a solid (`Bout.solids`'): its ends and zones, or a
/// shield's plate (its corners and half thickness), all of it that is met.
#[derive(Clone, Debug)]
pub struct Solid {
    pub base: V3,
    pub tip: V3,
    pub zones: Vec<SZone>,
    pub plate: Option<(Vec<V3>, f64)>,
}

#[inline]
fn dot(a: V3, c: V3) -> f64 {
    a[0] * c[0] + a[1] * c[1] + a[2] * c[2]
}

/// The closest points of segments p0–p1 and q0–q1: (s, t, squared
/// distance) (`closest`).
pub fn closest(p0: V3, p1: V3, q0: V3, q1: V3) -> (f64, f64, f64) {
    let d1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    let d2 = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]];
    let r = [p0[0] - q0[0], p0[1] - q0[1], p0[2] - q0[2]];
    let cl = |x: f64| if x < 0.0 { 0.0 } else if x > 1.0 { 1.0 } else { x };
    let (a, e, ff) = (dot(d1, d1), dot(d2, d2), dot(d2, r));
    let (s, t);
    if a <= 1e-18 && e <= 1e-18 {
        s = 0.0;
        t = 0.0;
    } else if a <= 1e-18 {
        s = 0.0;
        t = cl(ff / e);
    } else {
        let c = dot(d1, r);
        if e <= 1e-18 {
            t = 0.0;
            s = cl(-c / a);
        } else {
            let b = dot(d1, d2);
            let den = a * e - b * b;
            let s0 = if den > 1e-18 { cl((b * ff - c * e) / den) } else { 0.0 };
            let t0 = (b * s0 + ff) / e;
            if t0 < 0.0 {
                t = 0.0;
                s = cl(-c / a);
            } else if t0 > 1.0 {
                t = 1.0;
                s = cl((b - c) / a);
            } else {
                s = s0;
                t = t0;
            }
        }
    }
    let x = [p0[0] + d1[0] * s - q0[0] - d2[0] * t, p0[1] + d1[1] * s - q0[1] - d2[1] * t, p0[2] + d1[2] * s - q0[2] - d2[2] * t];
    (s, t, dot(x, x))
}

/// The least distance from segment p0–p1 to the flat convex polygon
/// `corners` (`plateGap`).
pub fn plate_gap(p0: V3, p1: V3, corners: &[V3]) -> f64 {
    let k = corners.len();
    let mut n = [0.0; 3];
    for i in 0..k {
        let (a, b) = (corners[i], corners[(i + 1) % k]);
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let ln = js::hypot3(n[0], n[1], n[2]);
    if !(ln > 0.0) {
        return f64::INFINITY;
    }
    n = [n[0] / ln, n[1] / ln, n[2] / ln];
    let c = corners[0];
    let d0 = dot([p0[0] - c[0], p0[1] - c[1], p0[2] - c[2]], n);
    let d1 = dot([p1[0] - c[0], p1[1] - c[1], p1[2] - c[2]], n);
    let inside = |p: V3| {
        for i in 0..k {
            let (a, b) = (corners[i], corners[(i + 1) % k]);
            let e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
            if dot([e[1] * q[2] - e[2] * q[1], e[2] * q[0] - e[0] * q[2], e[0] * q[1] - e[1] * q[0]], n) < 0.0 {
                return false;
            }
        }
        true
    };
    if (d0 <= 0.0 && d1 >= 0.0) || (d0 >= 0.0 && d1 <= 0.0) {
        let t = if d0 == d1 { 0.0 } else { d0 / (d0 - d1) };
        if inside(mix(p0, p1, t)) {
            return 0.0;
        }
    }
    let mut least = f64::INFINITY;
    if inside([p0[0] - n[0] * d0, p0[1] - n[1] * d0, p0[2] - n[2] * d0]) {
        least = d0.abs();
    }
    if inside([p1[0] - n[0] * d1, p1[1] - n[1] * d1, p1[2] - n[2] * d1]) {
        least = js::min(least, d1.abs());
    }
    for i in 0..k {
        least = js::min(least, closest(p0, p1, corners[i], corners[(i + 1) % k]).2.sqrt());
    }
    least
}

/// Whether blade `b` (zones `zb`) and solid `s` touch: where along the
/// solid (0..1), or −1 (`meets`).
pub fn meets(b: &Blade, zb: &[SZone], s: &Solid) -> f64 {
    if let Some((corners, half)) = &s.plate {
        for za in zb {
            let (pa, pb) = (mix(b.base, b.tip, za.from), mix(b.base, b.tip, za.to));
            if plate_gap(pa, pb, corners) <= za.half + half {
                return 0.0;
            }
        }
        return -1.0;
    }
    let (mut best, mut deep) = (-1.0, f64::NEG_INFINITY);
    for za in zb {
        let (pa, pb) = (mix(b.base, b.tip, za.from), mix(b.base, b.tip, za.to));
        for zs in &s.zones {
            let (qa, qb) = (mix(s.base, s.tip, zs.from), mix(s.base, s.tip, zs.to));
            let (_, t, d2) = closest(pa, pb, qa, qb);
            let depth = za.half + zs.half - d2.sqrt();
            if depth >= 0.0 && depth > deep {
                deep = depth;
                best = zs.from + (zs.to - zs.from) * t;
            }
        }
    }
    best
}

const MAX_FINE: f64 = 4096.0;

/// Where between `prev` and `blade` the weapon (zones `zb`, not empty)
/// first meets any of `solids`: (u, along, solid), or None
/// (`weaponTouch`, past its checks of what it is given).
pub fn weapon_touch(prev: Option<&Blade>, blade: &Blade, solids: &[Solid], zb: &[SZone]) -> Option<(f64, f64, usize)> {
    let met = |s: &Solid| s.plate.is_some() || !s.zones.is_empty();
    let first = |b: &Blade| {
        for (i, s) in solids.iter().enumerate() {
            if !met(s) {
                continue;
            }
            let along = meets(b, zb, s);
            if along >= 0.0 {
                return Some((along, i));
            }
        }
        None
    };
    let Some(prev) = prev else {
        return first(blade).map(|(along, i)| (1.0, along, i));
    };
    let thin = |zs: &[SZone]| zs.iter().fold(f64::INFINITY, |m, z| js::min(m, z.half));
    let others: Vec<&Solid> = solids.iter().filter(|s| met(s)).collect();
    if others.is_empty() {
        return None;
    }
    let least = others.iter().fold(f64::INFINITY, |m, s| js::min(m, match &s.plate {
        Some((_, half)) => *half,
        None => thin(&s.zones),
    }));
    let step = js::max(0.001, thin(zb) + least);
    let n = js::min(MAX_FINE, js::max(1.0, (js::max(dist(prev.base, blade.base), dist(prev.tip, blade.tip)) / step).ceil()));
    let mut i = 1.0;
    while i <= n {
        let u = i / n;
        if let Some((along, k)) = first(&Blade { base: mix(prev.base, blade.base, u), tip: mix(prev.tip, blade.tip, u) }) {
            return Some((u, along, k));
        }
        i += 1.0;
    }
    None
}
