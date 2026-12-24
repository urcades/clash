//! The creature lab, slice 1 (docs/creature-format.md): one plain-text file
//! is one creature. [`parse`] reads it, [`build`] sculpts it into voxels,
//! [`check`] says what is wrong with it, in words an agent can act on.
//!
//! Nothing here touches a fight yet: a creature may have any number of
//! parts at any size, and the game's bodies are still a man's 16. The page
//! at `/creatures` (`game/client/creatures.js`) shows what this makes.
//!
//! A creature is written standing, in the pose it is sculpted in, so its
//! parts meet in the grid exactly where they meet in the world (the dog,
//! sculpted on a man's rig, does not: its hind legs hang by threads).

use std::collections::{BTreeMap, HashMap, VecDeque};

use paperdoll::Json;

use crate::schema::{Tissue, VoxelKey, VoxelRow, VoxelState};
use crate::sever::{self, Anchor};
use crate::voxels::VOXEL_MM;

mod check;
mod read;
#[cfg(test)]
mod tests;

pub use check::{check, Check};
pub use read::parse;

pub type P = [f64; 3];

/// The game's own creatures, by name.
pub const FILES: [(&str, &str); 3] = [
    ("giant-crab", include_str!("../models/creatures/giant-crab.txt")),
    ("gem-giant", include_str!("../models/creatures/gem-giant.txt")),
    ("hydra", include_str!("../models/creatures/hydra.txt")),
];

/// The most voxels a creature may have, and the most parts.
pub const MAX_VOXELS: usize = 200_000;
pub const MAX_PARTS: usize = 64;

/// The most voxels in a loose speck that is swept off unasked.
const DUST: usize = 12;

/// What a material does for the body, and the tissue whose rules it takes.
pub const JOBS: [(&str, Tissue); 11] = [
    ("covers", Tissue::Skin),
    ("pads", Tissue::Fat),
    ("moves", Tissue::Muscle),
    ("holds", Tissue::Bone),
    ("signals", Tissue::Nerve),
    ("thinks", Tissue::Brain),
    ("pumps", Tissue::Heart),
    ("breathes", Tissue::Lung),
    ("digests", Tissue::Gut),
    ("sees", Tissue::EyeLeft),
    ("carries", Tissue::Artery),
];

/// What a part is for.
pub const PART_JOBS: [&str; 9] = ["trunk", "head", "jaw", "neck", "arm", "claw", "leg", "foot", "tail"];

#[derive(Clone, Debug)]
pub struct Matter {
    pub key: String,
    pub job: &'static str,
    pub tissue: Tissue,
    pub density: i64,
    /// shear yield, shear fail, impact yield, impact fail, absorb (per mille)
    pub figures: [i32; 5],
    pub rgb: [u8; 3],
}

/// Layers from the outside in: (material, depth mm); the last goes on to
/// the middle.
#[derive(Clone, Debug)]
pub struct Layers {
    pub name: String,
    pub of: Vec<(usize, f64)>,
}

#[derive(Clone, Debug)]
pub struct Swing {
    /// What it turns round.
    pub axis: P,
    pub lo: f64,
    pub hi: f64,
}

#[derive(Clone, Debug)]
pub struct Part {
    pub name: String,
    pub parent: Option<usize>,
    pub job: &'static str,
    pub at: P,
    pub layers: usize,
    /// The axis its limb bends round there (a straight limb's is x).
    pub bend: P,
    pub swings: Vec<Swing>,
}

#[derive(Clone, Copy, Debug)]
pub enum Form {
    /// middle, radii, and the turn that takes the world to its own axes
    Ball(P, P, [P; 3]),
    /// from, to, radius at each end
    Limb(P, P, f64, f64),
}

impl Form {
    /// The signed distance (mm), negative inside.
    pub fn far(&self, p: P) -> f64 {
        match self {
            Form::Ball(c, r, m) => {
                let d = sub(p, *c);
                let q = [dot(m[0], d), dot(m[1], d), dot(m[2], d)];
                let k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]);
                let k1 = len([q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2])]);
                if k1 < 1e-9 { -r[0].min(r[1]).min(r[2]) } else { k0 * (k0 - 1.0) / k1 }
            }
            Form::Limb(a, b, ra, rb) => {
                let (pa, ba) = (sub(p, *a), sub(*b, *a));
                let h = (dot(pa, ba) / dot(ba, ba).max(1e-9)).clamp(0.0, 1.0);
                len(sub(pa, scale(ba, h))) - (ra + (rb - ra) * h)
            }
        }
    }

    /// Its box: low and high corners.
    fn reach(&self) -> (P, P) {
        match self {
            Form::Ball(c, r, _) => {
                let r = r[0].max(r[1]).max(r[2]);
                (c.map(|v| v - r), c.map(|v| v + r))
            }
            Form::Limb(a, b, ra, rb) => {
                let r = ra.max(*rb);
                (std::array::from_fn(|i| a[i].min(b[i]) - r), std::array::from_fn(|i| a[i].max(b[i]) + r))
            }
        }
    }

    fn middle(&self) -> P {
        match self {
            Form::Ball(c, ..) => *c,
            Form::Limb(a, b, ..) => scale(add(*a, *b), 0.5),
        }
    }
}

/// Which parts a line is about: one, or every part whose name begins so
/// (`leg*`), or all (`*`).
#[derive(Clone, Debug)]
pub enum On {
    All,
    Some(Vec<usize>),
}

impl On {
    fn has(&self, part: usize) -> bool {
        match self {
            On::All => true,
            On::Some(v) => v.contains(&part),
        }
    }
}

#[derive(Clone, Debug)]
pub enum Where {
    In(Form),
    /// The outside faces up by at least this (per mille).
    Up(f64),
    /// Bands across an axis: every `period` mm, `width` of it.
    Bands(usize, f64, f64),
    /// Blotches: a share (per mille), of a size (mm).
    Blots(f64, f64),
}

#[derive(Clone, Debug)]
pub struct Paint {
    pub rgb: [u8; 3],
    pub on: On,
    pub at: Where,
}

/// An organ, a gem, an eye: a named shape of one material inside a part.
#[derive(Clone, Debug)]
pub struct Organ {
    pub name: String,
    pub matter: usize,
    pub part: usize,
    pub form: Form,
}

/// Nerve (or what serves for it) run from an organ to parts, by the joints
/// between them.
#[derive(Clone, Debug)]
pub struct Wire {
    pub matter: usize,
    pub radius: f64,
    pub organ: String,
    pub to: On,
}

#[derive(Clone, Debug)]
pub enum Expect {
    Joined,
    Wired,
    Stands,
    Parts(usize),
    VoxelsUnder(usize),
    HeightMm(f64, f64),
    /// The hard matter over an organ on its weakest side: at least (true)
    /// or at most this many mm.
    Cover(String, bool, f64),
}

#[derive(Clone, Debug, Default)]
pub struct Creature {
    pub name: String,
    pub title: String,
    pub about: String,
    pub matters: Vec<Matter>,
    pub layers: Vec<Layers>,
    pub parts: Vec<Part>,
    pub forms: Vec<(usize, Form)>,
    pub carves: Vec<(On, Form)>,
    pub patches: Vec<(usize, On, Form)>,
    /// (layers, mm round the joint, the parts whose joints)
    pub gaps: Vec<(usize, f64, On)>,
    pub rough: Vec<(On, f64, f64)>,
    pub organs: Vec<Organ>,
    pub wires: Vec<Wire>,
    pub paints: Vec<Paint>,
    /// How softly shapes run together, mm.
    pub blend: f64,
    /// The jobs its signal runs through, besides what thinks.
    pub signal: Vec<&'static str>,
    /// How many of which organs it dies without.
    pub dies: Option<(usize, Vec<String>)>,
    pub blood: String,
    pub expects: Vec<(String, Expect)>,
}

/// One voxel of a built creature.
#[derive(Clone, Copy, Debug)]
pub struct Voxel {
    pub at: [i32; 3],
    pub part: u8,
    pub matter: u8,
    /// Which organ it is, or [`NONE`].
    pub organ: u8,
    pub rgb: [u8; 3],
    /// How deep it lies, mm.
    pub deep: f32,
}
pub const NONE: u8 = u8::MAX;

#[derive(Clone, Debug)]
pub struct Built {
    pub voxels: Vec<Voxel>,
    pub index: HashMap<[i32; 3], u32>,
}

pub fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn add(a: P, b: P) -> P {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub fn scale(a: P, k: f64) -> P {
    a.map(|v| v * k)
}
pub fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn len(a: P) -> f64 {
    dot(a, a).sqrt()
}

const V: f64 = VOXEL_MM as f64;
pub const FACES: [[i32; 3]; 6] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

/// A cell's middle, mm (the lowest row rests on the floor, as a man's).
pub fn middle_of(c: [i32; 3]) -> P {
    [f64::from(c[0]) * V, f64::from(c[1]) * V + V / 2.0, f64::from(c[2]) * V]
}
pub fn cell_at(p: P) -> [i32; 3] {
    [(p[0] / V).round() as i32, ((p[1] - V / 2.0) / V).round() as i32, (p[2] / V).round() as i32]
}

fn hash(c: [i32; 3]) -> f64 {
    let mut h = (c[0] as u32).wrapping_mul(0x8da6_b343) ^ (c[1] as u32).wrapping_mul(0xd816_3841) ^ (c[2] as u32).wrapping_mul(0xcb1a_b31f);
    h ^= h >> 13;
    h = h.wrapping_mul(0x5bd1_e995);
    h ^= h >> 15;
    f64::from(h & 0xffff) / 65535.0
}

/// Smooth noise 0..1, `size` mm across.
fn noise(p: P, size: f64) -> f64 {
    let q = p.map(|v| v / size);
    let c = q.map(|v| v.floor());
    let f: P = std::array::from_fn(|i| { let t = q[i] - c[i]; t * t * (3.0 - 2.0 * t) });
    let mut out = 0.0;
    for k in 0..8 {
        let o = [k & 1, (k >> 1) & 1, (k >> 2) & 1];
        let w: f64 = (0..3).map(|i| if o[i] == 1 { f[i] } else { 1.0 - f[i] }).product();
        out += w * hash(std::array::from_fn(|i| c[i] as i32 + o[i]));
    }
    out
}

fn smin(a: f64, b: f64, k: f64) -> f64 {
    if k <= 0.0 {
        return a.min(b);
    }
    let h = (0.5 + 0.5 * (b - a) / k).clamp(0.0, 1.0);
    b * (1.0 - h) + a * h - k * h * (1.0 - h)
}

/// The creature as voxels. Deterministic.
pub fn build(c: &Creature) -> Result<Built, String> {
    // every cell a shape comes near: its distance by part (a part's own
    // shapes run together; parts run together only at a joint)
    let mut near: HashMap<[i32; 3], Vec<(u8, f64)>> = HashMap::new();
    let margin = c.blend + 2.0 * V;
    let too_big = || format!("{} is over {MAX_VOXELS} voxels: make it smaller, thinner, or hollow (carve)", c.name);
    for (part, form) in &c.forms {
        let (lo, hi) = form.reach();
        let (lo, hi) = (cell_at(lo.map(|v| v - margin)), cell_at(hi.map(|v| v + margin)));
        if (0..3).map(|i| f64::from(hi[i] - lo[i] + 1)).product::<f64>() > 4e6 {
            return Err(too_big());
        }
        for x in lo[0]..=hi[0] {
            for y in lo[1].max(0)..=hi[1] {
                for z in lo[2]..=hi[2] {
                    let d = form.far(middle_of([x, y, z]));
                    if d > margin {
                        continue;
                    }
                    let e = near.entry([x, y, z]).or_default();
                    match e.iter_mut().find(|(p, _)| usize::from(*p) == *part) {
                        Some((_, was)) => *was = smin(*was, d, c.blend),
                        None => e.push((*part as u8, d)),
                    }
                }
            }
        }
    }
    let kin = |a: u8, b: u8| c.parts[usize::from(a)].parent == Some(b.into()) || c.parts[usize::from(b)].parent == Some(a.into());
    let mut inside: BTreeMap<[i32; 3], u8> = BTreeMap::new();
    for (cell, ds) in &near {
        let p = middle_of(*cell);
        let &(part, d) = ds.iter().min_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0))).expect("a near cell has a part");
        let mut d = ds.iter().filter(|(q, _)| kin(part, *q)).fold(d, |d, (_, e)| smin(d, *e, c.blend));
        for (on, mm, size) in &c.rough {
            if on.has(part.into()) {
                d += mm * (noise(p, *size) * 2.0 - 1.0);
            }
        }
        for (on, form) in &c.carves {
            if on.has(part.into()) {
                d = d.max(-form.far(p));
            }
        }
        if d <= 0.0 {
            inside.insert(*cell, part);
        }
    }
    // (an organ is there whether or not a shape is: an eye stands out)
    for o in &c.organs {
        let (lo, hi) = o.form.reach();
        let (lo, hi) = (cell_at(lo), cell_at(hi));
        for x in lo[0]..=hi[0] {
            for y in lo[1].max(0)..=hi[1] {
                for z in lo[2]..=hi[2] {
                    if o.form.far(middle_of([x, y, z])) <= 0.0 {
                        inside.insert([x, y, z], o.part as u8);
                    }
                }
            }
        }
    }
    if inside.is_empty() {
        return Err(format!("{} has no shapes, so no body", c.name));
    }
    if inside.len() > MAX_VOXELS {
        return Err(format!("{} ({} voxels)", too_big(), inside.len()));
    }
    let deep = depths(&inside);
    let mut voxels = Vec::with_capacity(inside.len());
    let mut index = HashMap::with_capacity(inside.len());
    for ((cell, &part), &deep) in inside.iter().zip(&deep) {
        let p = middle_of(*cell);
        let ix = usize::from(part);
        let mut set = c.parts[ix].layers;
        // a joint's soft gap: where the part or one hanging from it hinges
        for (l, mm, on) in &c.gaps {
            let hinge = |j: usize| on.has(j) && len(sub(p, c.parts[j].at)) < *mm;
            if hinge(ix) || c.parts.iter().enumerate().any(|(j, q)| q.parent == Some(ix) && hinge(j)) {
                set = *l;
            }
        }
        for (l, on, form) in &c.patches {
            if on.has(ix) && form.far(p) <= 0.0 {
                set = *l;
            }
        }
        let mut left = deep;
        let of = &c.layers[set].of;
        let mut matter = of[of.len() - 1].0;
        for &(m, mm) in &of[..of.len() - 1] {
            if left <= mm {
                matter = m;
                break;
            }
            left -= mm;
        }
        index.insert(*cell, voxels.len() as u32);
        voxels.push(Voxel { at: *cell, part, matter: matter as u8, organ: NONE, rgb: c.matters[matter].rgb, deep: deep as f32 });
    }
    let mut b = Built { voxels, index };
    wire(c, &mut b);
    for (i, o) in c.organs.iter().enumerate() {
        for v in &mut b.voxels {
            if usize::from(v.part) == o.part && o.form.far(middle_of(v.at)) <= 0.0 {
                (v.matter, v.organ, v.rgb) = (o.matter as u8, i as u8, c.matters[o.matter].rgb);
            }
        }
    }
    // (dust: specks the game would drop at the first blow, left by the
    // grid where a joint is thin; a bigger loose piece the checker reports)
    let all = cells(c, &b);
    let s = split(&all, 0);
    let dust: std::collections::HashSet<[i32; 3]> = s.free.iter().filter(|p| p.len() <= DUST).flatten().chain(&s.crumbs)
        .map(|&i| all[i].at).filter(|at| b.voxels[b.index[at] as usize].organ == NONE).collect();
    if !dust.is_empty() {
        b.voxels.retain(|v| !dust.contains(&v.at));
        b.index = b.voxels.iter().enumerate().map(|(i, v)| (v.at, i as u32)).collect();
    }
    paint(c, &mut b);
    Ok(b)
}

/// How deep each cell lies: to the nearest empty cell's face, mm (by the
/// distances across faces, edges and corners; an inner hollow is outside).
fn depths(inside: &BTreeMap<[i32; 3], u8>) -> Vec<f64> {
    let cells: Vec<[i32; 3]> = inside.keys().copied().collect();
    let at: HashMap<[i32; 3], usize> = cells.iter().enumerate().map(|(i, c)| (*c, i)).collect();
    let mut around = Vec::new();
    for x in -1i32..=1 {
        for y in -1i32..=1 {
            for z in -1i32..=1 {
                if (x, y, z) != (0, 0, 0) {
                    around.push(([x, y, z], f64::from(x * x + y * y + z * z).sqrt() * V));
                }
            }
        }
    }
    // (two sweeps, one each way, over cells in order: a chamfer distance)
    let mut out = vec![f64::INFINITY; cells.len()];
    for forward in [true, false] {
        let mut step = |i: usize| {
            for (d, mm) in &around {
                let n = [cells[i][0] + d[0], cells[i][1] + d[1], cells[i][2] + d[2]];
                let from = at.get(&n).map_or(-V / 2.0, |&j| out[j]);
                out[i] = out[i].min(from + mm);
            }
        };
        if forward { (0..cells.len()).for_each(&mut step) } else { (0..cells.len()).rev().for_each(&mut step) }
    }
    out
}

/// The middle of a part's shapes.
fn heart_of(c: &Creature, part: usize) -> P {
    let f: Vec<P> = c.forms.iter().filter(|(p, _)| *p == part).map(|(_, f)| f.middle()).collect();
    if f.is_empty() { c.parts[part].at } else { scale(f.iter().fold([0.0; 3], |a, b| add(a, *b)), 1.0 / f.len() as f64) }
}

/// Runs each wire the shortest way through the flesh, across joints only,
/// and under the surface where it can.
fn wire(c: &Creature, b: &mut Built) {
    use std::cmp::Reverse;
    let kin = |a: u8, z: u8| a == z || c.parts[usize::from(a)].parent == Some(z.into()) || c.parts[usize::from(z)].parent == Some(a.into());
    for w in &c.wires {
        let Some(o) = c.organs.iter().find(|o| o.name == w.organ) else { continue };
        let n = b.voxels.len();
        let mut cost = vec![u32::MAX; n];
        let mut from = vec![u32::MAX; n];
        let mut q = std::collections::BinaryHeap::new();
        for (i, v) in b.voxels.iter().enumerate() {
            if usize::from(v.part) == o.part && o.form.far(middle_of(v.at)) <= 0.0 {
                cost[i] = 0;
                q.push(Reverse((0u32, i as u32)));
            }
        }
        while let Some(Reverse((d, i))) = q.pop() {
            let v = b.voxels[i as usize];
            if d > cost[i as usize] {
                continue;
            }
            for f in FACES {
                let Some(&j) = b.index.get(&[v.at[0] + f[0], v.at[1] + f[1], v.at[2] + f[2]]) else { continue };
                let t = &b.voxels[j as usize];
                let deep = f64::from(t.deep) / V;
                let e = d + if deep < 1.0 { 40 } else if deep < 2.0 { 14 } else { 10 };
                if kin(v.part, t.part) && e < cost[j as usize] {
                    (cost[j as usize], from[j as usize]) = (e, i);
                    q.push(Reverse((e, j)));
                }
            }
        }
        let mut path = std::collections::BTreeSet::new();
        for to in (0..c.parts.len()).filter(|&p| w.to.has(p)) {
            let aim = heart_of(c, to);
            let near = (0..n).filter(|&i| usize::from(b.voxels[i].part) == to && cost[i] < u32::MAX)
                .min_by(|&i, &j| len(sub(middle_of(b.voxels[i].at), aim)).total_cmp(&len(sub(middle_of(b.voxels[j].at), aim))));
            let mut at = near.map_or(u32::MAX, |i| i as u32);
            while at != u32::MAX && path.insert(at) {
                at = from[at as usize];
            }
        }
        let r = (w.radius / V).ceil() as i32;
        for i in path {
            let mid = b.voxels[i as usize];
            for x in -r..=r {
                for y in -r..=r {
                    for z in -r..=r {
                        if len([x, y, z].map(f64::from)) * V > w.radius {
                            continue;
                        }
                        let Some(&j) = b.index.get(&[mid.at[0] + x, mid.at[1] + y, mid.at[2] + z]) else { continue };
                        let v = &mut b.voxels[j as usize];
                        // (its thickness never shows: only its line may)
                        if (j == i || f64::from(v.deep) > V) && kin(v.part, mid.part) {
                            (v.matter, v.rgb) = (w.matter as u8, c.matters[w.matter].rgb);
                        }
                    }
                }
            }
        }
    }
}

fn paint(c: &Creature, b: &mut Built) {
    // each open voxel's outward way, from the empty cells round it
    let outs: Vec<Option<P>> = b.voxels.iter().map(|v| {
        if f64::from(v.deep) > 1.5 * V {
            return None;
        }
        let mut n = [0.0; 3];
        for x in -2..=2 {
            for y in -2..=2 {
                for z in -2..=2 {
                    if !b.index.contains_key(&[v.at[0] + x, v.at[1] + y, v.at[2] + z]) {
                        n = add(n, [f64::from(x), f64::from(y), f64::from(z)]);
                    }
                }
            }
        }
        Some(scale(n, 1.0 / len(n).max(1e-9)))
    }).collect();
    for (v, out) in b.voxels.iter_mut().zip(&outs) {
        let p = middle_of(v.at);
        let hidden = v.organ != NONE || c.matters[usize::from(v.matter)].job == "signals";
        if let Some(out) = out.filter(|_| !hidden) {
            for t in c.paints.iter().filter(|t| t.on.has(v.part.into())) {
                let hit = match &t.at {
                    Where::In(f) => f.far(p) <= 0.0,
                    Where::Up(pm) => out[1] * 1000.0 >= pm + 500.0 * (noise(p, 90.0) - 0.5),
                    Where::Bands(axis, period, width) => (p[*axis] + 30.0 * noise(p, 120.0)).rem_euclid(*period) < *width,
                    Where::Blots(pm, size) => {
                        // (noise bunches round its middle: spread it so a
                        // share is about the share asked for)
                        let n = noise(add(p, [977.0, 131.0, 503.0]), *size);
                        ((n - 0.5) * 1.7 + 0.5) * 1000.0 < *pm
                    }
                };
                if hit {
                    v.rgb = t.rgb;
                }
            }
        }
        // a little unevenness, so no face is flat colour; a gem stays clear
        let k = if v.organ == NONE { 0.9 + 0.2 * hash(v.at) } else { 1.0 };
        v.rgb = v.rgb.map(|x| (f64::from(x) * k).round().clamp(0.0, 255.0) as u8);
    }
}

/// The body as the game's structural walk takes it.
fn cells(c: &Creature, b: &Built) -> Vec<sever::Cell> {
    b.voxels.iter().map(|v| sever::Cell {
        key: VoxelKey { body: 1, part: v.part, x: v.at[0] as i16, y: v.at[1] as i16, z: v.at[2] as i16 },
        row: VoxelRow { tissue: c.matters[usize::from(v.matter)].tissue, state: VoxelState::Intact, mark: 0 },
        at: v.at,
    }).collect()
}

/// What stays with the trunk and what falls: the game's own rule
/// (`sever::split`, at the `sever.bridge_min` and `sever.crumb_max` the
/// game starts with).
fn split(cells: &[sever::Cell], trunk: usize) -> sever::Split {
    let knob = |k: &str| crate::tuning::KNOBS.iter().find(|x| x.key == k).map_or(0, |x| (x.default / 1000) as u32);
    sever::split(cells, Anchor::Part(trunk as u8), knob("sever.bridge_min"), knob("sever.crumb_max"))
}

/// The cells `from` reaches through what carries its signal.
fn signal_from(c: &Creature, b: &Built, from: impl Fn(&Voxel) -> bool) -> Vec<bool> {
    let carries = |v: &Voxel| {
        let m = &c.matters[usize::from(v.matter)];
        m.job == "thinks" || c.signal.contains(&m.job)
    };
    let mut seen = vec![false; b.voxels.len()];
    let mut q: VecDeque<usize> = (0..b.voxels.len()).filter(|&i| from(&b.voxels[i])).collect();
    q.iter().for_each(|&i| seen[i] = true);
    while let Some(i) = q.pop_front() {
        for d in FACES {
            let a = b.voxels[i].at;
            if let Some(&j) = b.index.get(&[a[0] + d[0], a[1] + d[1], a[2] + d[2]]) {
                let j = j as usize;
                if !seen[j] && carries(&b.voxels[j]) {
                    seen[j] = true;
                    q.push_back(j);
                }
            }
        }
    }
    seen
}

fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = u32::from(c[0]) << 16 | u32::from(*c.get(1).unwrap_or(&0)) << 8 | u32::from(*c.get(2).unwrap_or(&0));
        for k in 0..4 {
            out.push(if k <= c.len() { char::from(A[(n >> (18 - 6 * k)) as usize & 63]) } else { '=' });
        }
    }
    out
}

fn hex(rgb: [u8; 3]) -> Json {
    Json::Str(format!("{:02x}{:02x}{:02x}", rgb[0], rgb[1], rgb[2]))
}

/// A creature as the page draws it: its parts, materials, organs, and its
/// voxels packed in base 64 (each x, y, z as an i16, little end first, then
/// part, material, organ, r, g, b, and its depth in voxels), with what the
/// checker says of it.
pub fn json(c: &Creature, b: &Built, k: &Check) -> Json {
    let int = |v: f64| Json::Int(v.round() as i64);
    let s = |v: &str| Json::Str(v.into());
    let mut bytes = Vec::with_capacity(b.voxels.len() * 13);
    for v in &b.voxels {
        for a in v.at {
            bytes.extend((a as i16).to_le_bytes());
        }
        bytes.extend([v.part, v.matter, v.organ, v.rgb[0], v.rgb[1], v.rgb[2], (f64::from(v.deep) / V).min(255.0) as u8]);
    }
    let parts = c.parts.iter().map(|p| Json::Obj(vec![
        ("name".into(), s(&p.name)),
        ("parent".into(), Json::Int(p.parent.map_or(-1, |v| v as i64))),
        ("job".into(), s(p.job)),
        ("at".into(), Json::Arr(p.at.iter().map(|v| int(*v)).collect())),
        ("swings".into(), Json::Arr(p.swings.iter().map(|w| Json::Arr(w.axis.iter().map(|v| int(v * 1000.0)).chain([int(w.lo), int(w.hi)]).collect())).collect())),
    ])).collect();
    let matters = c.matters.iter().map(|m| Json::Obj(vec![("key".into(), s(&m.key)), ("job".into(), s(m.job)), ("rgb".into(), hex(m.rgb))])).collect();
    let organs = c.organs.iter().map(|o| Json::Obj(vec![("name".into(), s(&o.name)), ("job".into(), s(c.matters[o.matter].job))])).collect();
    Json::Obj(vec![
        ("name".into(), s(&c.name)),
        ("title".into(), s(&c.title)),
        ("about".into(), s(&c.about)),
        ("blood".into(), s(&c.blood)),
        ("voxel_mm".into(), Json::Int(VOXEL_MM.into())),
        ("ok".into(), Json::Bool(k.wrong.is_empty())),
        ("wrong".into(), Json::Arr(k.wrong.iter().map(|v| s(v)).collect())),
        ("facts".into(), Json::Arr(k.facts.iter().map(|v| s(v)).collect())),
        ("parts".into(), Json::Arr(parts)),
        ("matters".into(), Json::Arr(matters)),
        ("organs".into(), Json::Arr(organs)),
        ("count".into(), Json::Int(b.voxels.len() as i64)),
        ("voxels".into(), Json::Str(base64(&bytes))),
    ])
}

/// A file read, built, checked and packed for the page.
pub fn made(text: &str) -> Result<Json, String> {
    let c = parse(text)?;
    let b = build(&c)?;
    let k = check(&c, &b);
    Ok(json(&c, &b, &k))
}

/// The game's creature `name`, made once and kept (the page asks for it).
pub fn kept(name: &str) -> Option<&'static str> {
    use std::sync::OnceLock;
    static MADE: [OnceLock<String>; FILES.len()] = [const { OnceLock::new() }; FILES.len()];
    let i = FILES.iter().position(|(n, _)| *n == name)?;
    Some(MADE[i].get_or_init(|| made(FILES[i].1).map_or_else(|why| Json::Obj(vec![("error".into(), Json::Str(why))]).to_string(), |j| j.to_string())))
}

/// The default man's voxels as the page draws a creature's, to stand
/// beside one for size.
pub fn man_json() -> String {
    let mut bytes = Vec::new();
    let mut n = 0;
    for (ix, f) in crate::voxels::fills().iter().enumerate() {
        let o = crate::voxels::cell_of(crate::anatomy::body_pivot(ix as u8));
        for ((x, y, z), _) in f {
            for a in [o[0] + i32::from(*x), o[1] + i32::from(*y), o[2] + i32::from(*z)] {
                bytes.extend((a as i16).to_le_bytes());
            }
            bytes.extend([0, 0, NONE, 150, 146, 138, 0]);
            n += 1;
        }
    }
    Json::Obj(vec![("count".into(), Json::Int(n)), ("voxels".into(), Json::Str(base64(&bytes)))]).to_string()
}
