//! Beasts, slice 1 (docs/superpowers/specs/2026-12-17-beasts-design.md):
//! the dog's body.
//!
//! A dog is built on a man's 16 parts, joints and pivots (so every rule
//! that judges a blow, a wound, a cut or a death is the same rule): the
//! front legs are the arm slots (upper arm, forearm, hand as the pastern,
//! fingers as the toes and paw), the hind legs the leg slots (thigh and
//! shin in the leg, the foot as the hock and paw), the chest the torso,
//! the belly and haunch the hips. It stands in [`stance`]: the root tipped
//! face down (pitch a quarter turn, the spine level), the arms and legs
//! turned down under it, the neck and head lifted.
//!
//! Its voxels are sculpted where the dog stands (a few ellipsoids and
//! tapered capsules on the stance's bones, blended), then each part's are
//! taken back into the part's own frame through the stance's bone (a cell
//! of the part is kept when its centre, posed, is inside the dog and
//! nearest that part's shapes). The parts' cells then sit in the body's
//! rest grid as a man's do (pivot cell + local), where the structural walk
//! and the signal's flood look for them; posed parts that meet at a joint
//! do not always meet there, so [`fill`] joins them: every part's flesh to
//! the trunk's by the shortest line of muscle (face to face), and every
//! nerve to the brain by the shortest line through flesh.

use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::sync::OnceLock;

use crate::anatomy::{
    body_pivot, HEAD, HIPS, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM,
    LOWER_RIGHT_ARM, NECK, RIGHT_FINGERS, RIGHT_FOOT, RIGHT_HAND, RIGHT_LEG, TORSO,
    UPPER_LEFT_ARM, UPPER_RIGHT_ARM,
};
use crate::pose::Pose;
use crate::rig::{self, DOFS, LEFT_SHIN, RIGHT_SHIN};
use crate::schema::{PartIx, Tissue};
use crate::voxels::{cell_of, eye_cells, Fill, VOXEL_MM};

/// The stance's joint angles (centidegrees), by joint key and dof: the
/// page holds a dog in exactly these (`creature.js`'s `DOG_STANCE`, the
/// same numbers). Shoulders flexed a quarter turn and drawn in a little,
/// elbows, wrists and knuckles straight (it stands on its toes); hips
/// flexed past the vertical, knees bent back, the hock straightened
/// down; neck and head lifted.
pub const STANCE: [(&str, &[i32]); 15] = [
    ("upper-left-arm", &[9000, -1200, 0]),
    ("upper-right-arm", &[9000, -1200, 0]),
    ("lower-left-arm", &[0]),
    ("lower-right-arm", &[0]),
    ("left-hand", &[0, 0]),
    ("right-hand", &[0, 0]),
    ("left-fingers", &[0]),
    ("right-fingers", &[0]),
    ("left-leg", &[11000, 0, 0]),
    ("right-leg", &[11000, 0, 0]),
    ("left-knee", &[7500]),
    ("right-knee", &[7500]),
    ("left-foot", &[-3500, 0]),
    ("right-foot", &[-3500, 0]),
    ("neck", &[0, 2000, 0]),
];
/// The head's lift (its pitch dof), apart so `STANCE` stays one shape.
pub const HEAD_PITCH_CDEG: i32 = 3000;
/// The root's pitch: face down, the spine level (mrad).
pub const PITCH_MRAD: i32 = 1571;
/// The root's lift that sets its paws on the floor (mm).
pub const LIFT_MM: i32 = 740;

/// The stance as a pose at the origin facing yaw 0 (`pos` and `yaw` are
/// the caller's).
pub fn stance() -> Pose {
    let mut angles = [0i32; DOFS];
    for (key, v) in STANCE {
        let at = rig::first_dof(key).expect("a stance key is a joint");
        angles[at..at + v.len()].copy_from_slice(v);
    }
    let head = rig::first_dof("head").expect("the head is a joint");
    angles[head + 1] = HEAD_PITCH_CDEG;
    Pose { pos_mm: [0, 0, 0], yaw_mrad: 0, lift_mm: 0, pitch_mrad: PITCH_MRAD, angles_cdeg: angles, ..Pose::rest([0; 3], 0) }
}

type P = [f64; 3];

fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: P, b: P) -> P {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn len(a: P) -> f64 {
    dot(a, a).sqrt()
}

/// A bone matrix applied to a part-local point (mm).
fn apply(m: &[f32; 16], l: P) -> P {
    std::array::from_fn(|i| {
        f64::from(m[i]) * l[0] + f64::from(m[4 + i]) * l[1] + f64::from(m[8 + i]) * l[2] + f64::from(m[12 + i])
    })
}

/// Which bone of a leg a shape belongs to (a leg part's cells above the
/// knee follow the leg's bone, below it the shin's).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Zone {
    Any,
    Thigh,
    Shin,
}

#[derive(Clone, Copy)]
enum Shape {
    /// centre, radii
    Ellipsoid(P, P),
    /// from, to, radius at each end
    Capsule(P, P, f64, f64),
}

impl Shape {
    /// Signed distance (mm), negative inside (the ellipsoid's is the
    /// usual bound, good near its surface).
    fn sdf(&self, p: P) -> f64 {
        match *self {
            Shape::Ellipsoid(c, r) => {
                let q = sub(p, c);
                let k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]);
                let k1 = len([q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2])]);
                if k1 < 1e-9 {
                    -r[0].min(r[1]).min(r[2])
                } else {
                    k0 * (k0 - 1.0) / k1
                }
            }
            Shape::Capsule(a, b, ra, rb) => {
                let (pa, ba) = (sub(p, a), sub(b, a));
                let h = (dot(pa, ba) / dot(ba, ba)).clamp(0.0, 1.0);
                len(sub(pa, [ba[0] * h, ba[1] * h, ba[2] * h])) - (ra + (rb - ra) * h)
            }
        }
    }
}

/// The trunk's shapes are the torso's in front of the waist, the hips'
/// behind it.
const TRUNK: PartIx = PartIx::MAX;

struct Dog {
    shapes: Vec<(Shape, PartIx, Zone)>,
    /// the waist's z (world, stance): the trunk's split
    waist_z: f64,
    /// bone lines: (from, to, radius); nerve lines: (from, to)
    bones: Vec<(P, P, f64)>,
    nerves: Vec<(P, P)>,
    arteries: Vec<(P, P)>,
    /// the spine's line (the cord inside, bone round it)
    spine: Vec<P>,
}

/// The blend of the shapes' distances (mm): a smooth union, `k` wide.
fn blend(d: &[f64]) -> f64 {
    const K: f64 = 30.0;
    let mut acc = d[0];
    for &e in &d[1..] {
        let h = (0.5 + 0.5 * (e - acc) / K).clamp(0.0, 1.0);
        acc = e * (1.0 - h) + acc * h - K * h * (1.0 - h);
    }
    acc
}

fn seg_dist(p: P, a: P, b: P) -> f64 {
    let (pa, ba) = (sub(p, a), sub(b, a));
    let h = (dot(pa, ba) / dot(ba, ba)).clamp(0.0, 1.0);
    len(sub(pa, [ba[0] * h, ba[1] * h, ba[2] * h]))
}

impl Dog {
    /// (slice 5) `deer`: the deer's sculpt on the same stance, the dog's
    /// changed: a slighter, deeper trunk, thin legs on small hooves, a
    /// slim neck, a long narrow muzzle, big ears, antlers, a short tail.
    fn new(m: &[[f32; 16]; rig::BONES], deer: bool) -> Dog {
        // (trunk radii, leg radii, neck radii: the dog's × these)
        let (tw, tl, nk) = if deer { (0.8, 0.75, 0.75) } else { (1.0, 1.0, 1.0) };
        let j = |b: usize, l: P| apply(&m[b], l);
        let o = [0.0; 3];
        let waist = j(TORSO as usize, o);
        let mut shapes: Vec<(Shape, PartIx, Zone)> = Vec::new();
        let mut bones = Vec::new();
        let mut nerves = Vec::new();
        let mut arteries = Vec::new();
        // (the stance faces world −z: the dog's front is −z, its left +x
        // by the yaw's half turn mirrored, so the shapes are written
        // mirror-symmetric in x)
        shapes.push((Shape::Ellipsoid([0.0, -85.0, -1320.0], [150.0 * tw, 170.0, 215.0]), TRUNK, Zone::Any));
        shapes.push((Shape::Ellipsoid([0.0, -45.0, -1080.0], [115.0 * tw, 115.0, 215.0]), TRUNK, Zone::Any));
        shapes.push((Shape::Ellipsoid([0.0, -20.0, -1450.0], [120.0 * tw, 120.0, 120.0]), TRUNK, Zone::Any));
        let sides: [(PartIx, PartIx, PartIx, PartIx, PartIx, PartIx, usize); 2] = [
            (UPPER_LEFT_ARM, LOWER_LEFT_ARM, LEFT_HAND, LEFT_FINGERS, LEFT_LEG, LEFT_FOOT, LEFT_SHIN),
            (UPPER_RIGHT_ARM, LOWER_RIGHT_ARM, RIGHT_HAND, RIGHT_FINGERS, RIGHT_LEG, RIGHT_FOOT, RIGHT_SHIN),
        ];
        for (ua, la, hand, fingers, leg, foot, shin) in sides {
            let sh = j(ua as usize, o);
            let el = j(la as usize, o);
            let wr = j(hand as usize, o);
            let kn = j(fingers as usize, o);
            let tip = j(fingers as usize, [0.0, -140.0, 0.0]);
            let hip = j(leg as usize, o);
            let knee = j(shin, knee_point(leg));
            let ank = j(foot as usize, o);
            let paw = j(foot as usize, [0.0, 0.0, 125.0]);
            let sx = hip[0].signum();
            // (a deer's hoof: small and narrow, not a paw)
            let hoof: P = if deer { [22.0, 20.0, 30.0] } else { [34.0, 22.0, 46.0] };
            shapes.push((Shape::Ellipsoid([sx * 92.0 * tw, -70.0, -930.0], [80.0 * tw, 135.0, 135.0]), HIPS, Zone::Any));
            shapes.push((Shape::Capsule(sh, el, 62.0 * tw, 46.0 * tl), ua, Zone::Any));
            shapes.push((Shape::Capsule(el, wr, 38.0 * tl, 28.0 * tl), la, Zone::Any));
            shapes.push((Shape::Capsule(wr, kn, 27.0 * tl.max(0.8), 25.0 * tl.max(0.8)), hand, Zone::Any));
            shapes.push((Shape::Capsule(kn, tip, 25.0 * tl.max(0.8), 24.0 * tl.max(0.8)), fingers, Zone::Any));
            shapes.push((Shape::Ellipsoid(add(tip, [0.0, 8.0, -22.0]), hoof), fingers, Zone::Any));
            shapes.push((Shape::Capsule(hip, knee, 70.0 * tw, 48.0 * tl), leg, Zone::Thigh));
            shapes.push((Shape::Capsule(knee, ank, 36.0 * tl, 28.0 * tl), leg, Zone::Shin));
            shapes.push((Shape::Capsule(ank, paw, 26.0 * tl.max(0.8), 26.0 * tl.max(0.8)), foot, Zone::Any));
            shapes.push((Shape::Ellipsoid(add(paw, [0.0, 8.0, -22.0]), hoof), foot, Zone::Any));
            bones.extend([(sh, el, 22.0), (el, wr, 16.0), (wr, kn, 13.0), (kn, tip, 12.0)]);
            bones.extend([(hip, knee, 24.0), (knee, ank, 17.0), (ank, paw, 13.0)]);
            // (the nerves run behind the bones, the arteries in front)
            let back = |p: P, d: f64| add(p, [0.0, 0.0, d]);
            nerves.extend([(back(sh, 30.0), back(el, 22.0)), (back(el, 22.0), back(wr, 18.0)), (back(wr, 18.0), back(kn, 14.0))]);
            nerves.extend([(back(hip, 34.0), back(knee, 26.0)), (back(knee, 26.0), back(ank, 18.0))]);
            arteries.extend([(back(sh, -32.0), back(el, -26.0)), (back(el, -26.0), back(wr, -20.0))]);
            arteries.extend([(add(hip, [-sx * 30.0, 0.0, -30.0]), add(knee, [-sx * 20.0, 0.0, -24.0]))]);
        }
        // the neck and head
        shapes.push((Shape::Capsule([0.0, -20.0, -1440.0], [0.0, 55.0, -1600.0], 95.0 * nk, 72.0 * nk), NECK, Zone::Any));
        if deer {
            // a narrow skull and a long, slim muzzle; big ears out to the
            // sides; antlers up and back off the crown, a tine forward
            shapes.push((Shape::Ellipsoid([0.0, 75.0, -1665.0], [66.0, 66.0, 92.0]), HEAD, Zone::Any));
            shapes.push((Shape::Capsule([0.0, 45.0, -1700.0], [0.0, 0.0, -1870.0], 40.0, 22.0), HEAD, Zone::Any));
            for sx in [-1.0, 1.0] {
                shapes.push((Shape::Ellipsoid([sx * 78.0, 135.0, -1625.0], [42.0, 22.0, 18.0]), HEAD, Zone::Any));
                let base = [sx * 34.0, 130.0, -1640.0];
                let top = [sx * 95.0, 300.0, -1560.0];
                shapes.push((Shape::Capsule(base, top, 17.0, 14.0), HEAD, Zone::Any));
                shapes.push((Shape::Capsule([sx * 62.0, 210.0, -1600.0], [sx * 70.0, 270.0, -1680.0], 14.0, 13.0), HEAD, Zone::Any));
                shapes.push((Shape::Capsule(top, [sx * 120.0, 330.0, -1500.0], 14.0, 13.0), HEAD, Zone::Any));
                arteries.push(([sx * 30.0, -45.0, -1440.0], [sx * 26.0, 15.0, -1590.0]));
            }
            // a short tail
            shapes.push((Shape::Capsule([0.0, 20.0, -880.0], [0.0, 70.0, -800.0], 30.0, 22.0), HIPS, Zone::Any));
        } else {
            shapes.push((Shape::Ellipsoid([0.0, 75.0, -1665.0], [80.0, 72.0, 100.0]), HEAD, Zone::Any));
            shapes.push((Shape::Capsule([0.0, 45.0, -1700.0], [0.0, 10.0, -1850.0], 48.0, 30.0), HEAD, Zone::Any));
            shapes.push((Shape::Ellipsoid([0.0, 10.0, -1735.0], [48.0, 40.0, 70.0]), HEAD, Zone::Any));
            for sx in [-1.0, 1.0] {
                shapes.push((Shape::Ellipsoid([sx * 55.0, 140.0, -1635.0], [22.0, 48.0, 16.0]), HEAD, Zone::Any));
                arteries.push(([sx * 38.0, -45.0, -1440.0], [sx * 32.0, 15.0, -1590.0]));
            }
            // a stub of a tail
            shapes.push((Shape::Capsule([0.0, 10.0, -880.0], [0.0, 90.0, -720.0], 28.0, 18.0), HIPS, Zone::Any));
        }
        // the spine: from the skull's base along the back's top to the tail
        let spine = vec![[0.0, 70.0, -1600.0], [0.0, -15.0, -1450.0], [0.0, 20.0, -1300.0], [0.0, 20.0, -1100.0], [0.0, 10.0, -900.0]];
        Dog { shapes, waist_z: waist[2], bones, nerves, arteries, spine }
    }

    /// The blended distance at `p` and the part (and zone) whose shape is
    /// nearest.
    fn at(&self, p: P) -> (f64, PartIx, Zone) {
        let d: Vec<f64> = self.shapes.iter().map(|(s, _, _)| s.sdf(p)).collect();
        let (i, _) = d.iter().enumerate().fold((0, f64::INFINITY), |(bi, bd), (i, &v)| if v < bd { (i, v) } else { (bi, bd) });
        let (_, part, zone) = self.shapes[i];
        let part = if part == TRUNK {
            if p[2] < self.waist_z { TORSO } else { HIPS }
        } else {
            part
        };
        (blend(&d), part, zone)
    }

    /// The tissue at `p` (world, stance) of a part's cell `depth` mm
    /// inside the skin.
    fn tissue(&self, part: PartIx, p: P, depth: f64) -> Tissue {
        let v = f64::from(VOXEL_MM);
        let trunk = part == TORSO || part == HIPS;
        let ell = |c: P, r: P| {
            let q = sub(p, c);
            (q[0] / r[0]).powi(2) + (q[1] / r[1]).powi(2) + (q[2] / r[2]).powi(2) <= 1.0
        };
        let spine = self.spine.windows(2).map(|w| seg_dist(p, w[0], w[1])).fold(f64::INFINITY, f64::min);
        if depth < v {
            return Tissue::Skin;
        }
        if part != HEAD && spine <= 11.0 {
            return Tissue::Nerve;
        }
        if part != HEAD && spine <= 32.0 {
            return Tissue::Bone;
        }
        if self.nerves.iter().any(|&(a, b)| seg_dist(p, a, b) <= 12.0) {
            return Tissue::Nerve;
        }
        if self.bones.iter().any(|&(a, b, r)| seg_dist(p, a, b) <= r) {
            return Tissue::Bone;
        }
        if trunk && depth < 2.0 * v {
            return Tissue::Fat;
        }
        if part == HEAD {
            if ell([0.0, 85.0, -1650.0], [46.0, 40.0, 56.0]) {
                return Tissue::Brain;
            }
            // the skull round the brain, and the jaw's bone down the muzzle
            if ell([0.0, 80.0, -1658.0], [70.0, 62.0, 84.0]) || seg_dist(p, [0.0, 0.0, -1700.0], [0.0, -5.0, -1840.0]) <= 18.0 {
                return Tissue::Bone;
            }
        }
        if part == NECK && seg_dist(p, [0.0, -50.0, -1440.0], [0.0, 0.0, -1590.0]) <= 14.0 {
            // (the windpipe: as a man's throat, muscle; kept for a later slice)
            return Tissue::Muscle;
        }
        if self.arteries.iter().any(|&(a, b)| seg_dist(p, a, b) <= 10.0) {
            return Tissue::Artery;
        }
        if part == TORSO {
            if ell([0.0, -165.0, -1370.0], [48.0, 55.0, 52.0]) {
                return Tissue::Heart;
            }
            if ell([75.0, -90.0, -1300.0], [62.0, 95.0, 120.0]) || ell([-75.0, -90.0, -1300.0], [62.0, 95.0, 120.0]) {
                return Tissue::Lung;
            }
        }
        if trunk && ell([0.0, -95.0, -1110.0], [82.0, 72.0, 150.0]) {
            return if p[2] < -1200.0 && p[0] < 0.0 {
                Tissue::Liver
            } else if p[2] < -1170.0 {
                Tissue::Stomach
            } else if p[2] < -1150.0 && p[0] > 40.0 {
                Tissue::Spleen
            } else {
                Tissue::Intestine
            };
        }
        Tissue::Muscle
    }
}

/// The knee in its leg's frame (mm), as the rig puts it.
fn knee_point(leg: PartIx) -> P {
    let k = rig::knee_mm_of(leg);
    [k[0], k[1], k[2]]
}

type Cell = [i32; 3];

const FACES: [Cell; 6] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

fn step(c: Cell, d: Cell) -> Cell {
    [c[0] + d[0], c[1] + d[1], c[2] + d[2]]
}

/// The dog's voxels, part by part in `PARTS` order, in each part's own
/// frame. Deterministic; made once (`voxels::fills_for`).
pub fn fill() -> [Fill; 16] {
    fill_of(crate::creature::DOG)
}

/// (Slice 5) The voxels of a beast of `kind` sculpted the dog's way, on
/// the dog's stance: the deer's, else the dog's.
pub fn fill_of(kind: u8) -> [Fill; 16] {
    let m = rig::matrices(&stance());
    let dog = Dog::new(&m, kind == crate::creature::DEER);
    let v = f64::from(VOXEL_MM);
    // where each part's posed cells may be: the world box of the dog,
    // sampled coarsely, each part's inside points taken back to its frame
    let mut world_pts: Vec<Vec<P>> = vec![Vec::new(); 16];
    let mut x = -340.0;
    while x <= 340.0 {
        let mut y = -800.0;
        while y <= 380.0 {
            let mut z = -1960.0;
            while z <= -620.0 {
                let p = [x, y, z];
                let (d, part, _) = dog.at(p);
                if d <= v {
                    world_pts[part as usize].push(p);
                }
                z += v;
            }
            y += v;
        }
        x += v;
    }
    // rest cell -> (part, local cell, tissue); the trunk first, so a
    // limb's cell never takes the trunk's place
    let mut rest: BTreeMap<Cell, (PartIx, Cell, Tissue)> = BTreeMap::new();
    let order = [HIPS, TORSO, NECK, HEAD, UPPER_LEFT_ARM, LOWER_LEFT_ARM, LEFT_HAND, LEFT_FINGERS, UPPER_RIGHT_ARM, LOWER_RIGHT_ARM, RIGHT_HAND, RIGHT_FINGERS, LEFT_LEG, LEFT_FOOT, RIGHT_LEG, RIGHT_FOOT];
    for part in order {
        let pts = &world_pts[part as usize];
        if pts.is_empty() {
            continue;
        }
        let bones: Vec<usize> = match part {
            LEFT_LEG => vec![LEFT_LEG as usize, LEFT_SHIN],
            RIGHT_LEG => vec![RIGHT_LEG as usize, RIGHT_SHIN],
            p => vec![p as usize],
        };
        let mut cells: BTreeSet<Cell> = BTreeSet::new();
        for &b in &bones {
            let inv = invert(&m[b]);
            let (mut lo, mut hi) = ([i32::MAX; 3], [i32::MIN; 3]);
            for &p in pts {
                let l = apply(&inv, p);
                for a in 0..3 {
                    let c = (l[a] / v).round() as i32;
                    lo[a] = lo[a].min(c - 2);
                    hi[a] = hi[a].max(c + 2);
                }
            }
            for x in lo[0]..=hi[0] {
                for y in lo[1]..=hi[1] {
                    for z in lo[2]..=hi[2] {
                        cells.insert([x, y, z]);
                    }
                }
            }
        }
        let o = cell_of(body_pivot(part));
        for c in cells {
            let Ok(y16) = i16::try_from(c[1]) else { continue };
            let bone = rig::bone_of(part, y16);
            let w = apply(&m[bone], [f64::from(c[0]) * v, f64::from(c[1]) * v, f64::from(c[2]) * v]);
            let (d, owner, zone) = dog.at(w);
            if d > 0.0 || owner != part {
                continue;
            }
            let want = if bone == LEFT_SHIN || bone == RIGHT_SHIN { Zone::Shin } else { Zone::Thigh };
            if (part == LEFT_LEG || part == RIGHT_LEG) && zone != want {
                continue;
            }
            let r = step(o, c);
            rest.entry(r).or_insert((part, c, dog.tissue(part, w, -d)));
        }
    }
    skin_over(&mut rest);
    set_eyes(&mut rest);
    join_flesh(&mut rest);
    seed_nerves(&mut rest);
    join_nerves(&mut rest);
    skin_bridges(&mut rest);
    let mut fills: [Fill; 16] = Default::default();
    for (part, c, t) in rest.values() {
        let local = c.map(|v| {
            assert!(i8::try_from(v).is_ok(), "a dog voxel's coordinate {v} does not fit the wire's i8");
            v as i16
        });
        fills[*part as usize].push(((local[0], local[1], local[2]), *t));
    }
    for f in &mut fills {
        f.sort();
    }
    fills
}

/// The inverse of a rigid bone matrix (rotation and translation).
fn invert(m: &[f32; 16]) -> [f32; 16] {
    let r = |i: usize, j: usize| f64::from(m[4 * j + i]);
    let t = [f64::from(m[12]), f64::from(m[13]), f64::from(m[14])];
    let mut out = [0.0f32; 16];
    for i in 0..3 {
        for j in 0..3 {
            out[4 * j + i] = r(j, i) as f32;
        }
        out[12 + i] = -(0..3).map(|k| r(k, i) * t[k]).sum::<f64>() as f32;
    }
    out[15] = 1.0;
    out
}

/// Skin on every cell with a face open in the rest grid: the page draws a
/// body's faces by its rest grid, so a part's cut face at a joint (where
/// its neighbour, posed elsewhere, is not beside it at rest) would show
/// its muscle, bone or brain; it shows the coat instead.
fn skin_over(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    let open: Vec<Cell> = rest.keys().filter(|c| FACES.iter().any(|&d| !rest.contains_key(&step(**c, d)))).copied().collect();
    for c in open {
        rest.get_mut(&c).expect("an open cell is the body's").2 = Tissue::Skin;
    }
}

/// The joining lines' muscle, where open in the rest grid, laid as skin
/// too, but for the cell where a line meets another part's flesh (across
/// parts only flesh holds flesh in the structural walk: `sever::may_hold`).
fn skin_bridges(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    let open: Vec<Cell> = rest
        .iter()
        .filter(|(c, e)| e.2 == Tissue::Muscle && FACES.iter().any(|&d| !rest.contains_key(&step(**c, d))))
        .filter(|(c, e)| !FACES.iter().any(|&d| rest.get(&step(**c, d)).is_some_and(|n| n.0 != e.0 && inner(n.2))))
        .map(|(c, _)| *c)
        .collect();
    for c in open {
        rest.get_mut(&c).expect("an open cell is the body's").2 = Tissue::Skin;
    }
}

/// Where a beast's parts hold to one another: pairs of its cells (part and
/// place in it), of two parts next in the rig, that touch as it stands.
///
/// The structural walk (`sever::split`) goes by the rest grid, where a man's
/// parts lie against one another; a beast's are sculpted in its stance, so
/// there its limbs lie apart, joined by `join_flesh`'s lines one cell wide,
/// which hold nothing: any cut anywhere dropped the hind legs.
/// `sever::split_for` puts back what these still hold. What is loose in an
/// untouched beast even so (a deer's ear) holds by what it touches at rest,
/// each such pair counted as many times as a hold needs.
pub fn welds(kind: u8) -> &'static [(Spot, Spot)] {
    static WELDS: [OnceLock<Vec<(Spot, Spot)>>; 2] = [const { OnceLock::new() }; 2];
    match kind {
        crate::creature::DOG => WELDS[0].get_or_init(|| find_welds(kind)),
        crate::creature::DEER => WELDS[1].get_or_init(|| find_welds(kind)),
        _ => &[],
    }
}

/// A cell of a body: its part, and its place in that part.
pub type Spot = (PartIx, (i16, i16, i16));

/// How many of a beast's welds must be left for one lump to hold another.
pub const WELD_MIN: usize = 3;

fn find_welds(kind: u8) -> Vec<(Spot, Spot)> {
    use crate::sever;
    let fills = crate::voxels::fills_for(&crate::build::Build { kind, ..crate::build::DEFAULT });
    let m = rig::matrices(&stance());
    let v = f64::from(VOXEL_MM);
    let mut posed: HashMap<Cell, Vec<(Spot, P)>> = HashMap::new();
    let mut cells = Vec::new();
    for (ix, fill) in fills.iter().enumerate().take(16) {
        let part = ix as PartIx;
        let o = cell_of(body_pivot(part));
        for &((x, y, z), t) in fill {
            let at = [f64::from(x) * v, f64::from(y) * v, f64::from(z) * v];
            let w = apply(&m[rig::bone_of(part, y)], at);
            if inner(t) {
                posed.entry(w.map(|c| (c / v).floor() as i32)).or_default().push(((part, (x, y, z)), w));
            }
            cells.push(sever::Cell {
                key: crate::schema::VoxelKey { body: 1, part, x, y, z },
                row: crate::schema::VoxelRow { tissue: t, state: crate::schema::VoxelState::Intact, mark: 0 },
                at: [o[0] + i32::from(x), o[1] + i32::from(y), o[2] + i32::from(z)],
            });
        }
    }
    // (a leg is one part on two bones: its thigh and its shin)
    let next = |a: &Spot, b: &Spot| {
        crate::anatomy::parent_of(a.0) == Some(b.0) || crate::anatomy::parent_of(b.0) == Some(a.0) || (a.0 == b.0 && rig::bone_of(a.0, a.1.1) != rig::bone_of(b.0, b.1.1))
    };
    let mut out = Vec::new();
    for (c, here) in &posed {
        for d in (0..27).map(|i| [i % 3 - 1, i / 3 % 3 - 1, i / 9 - 1]) {
            for (b, q) in posed.get(&step(*c, d)).into_iter().flatten() {
                for (a, p) in here {
                    if a < b && next(a, b) && len(sub(*p, *q)) < 1.5 * v {
                        out.push((*a, *b));
                    }
                }
            }
        }
    }
    // what an untouched one would still drop
    let spot = |i: usize| -> Spot { (cells[i].key.part, (cells[i].key.x, cells[i].key.y, cells[i].key.z)) };
    let place: HashMap<Cell, usize> = cells.iter().enumerate().map(|(i, c)| (c.at, i)).collect();
    for skin in [false, true] {
        let mut s = sever::split_with(&cells, sever::Anchor::Part(HIPS), 3, 6, &|_| skin);
        sever::weld(&cells, &mut s, &out);
        for g in s.free.iter().chain(std::iter::once(&s.crumbs)) {
            let loose: BTreeSet<usize> = g.iter().copied().collect();
            for &i in g {
                for d in FACES {
                    if let Some(&n) = place.get(&step(cells[i].at, d)).filter(|n| !loose.contains(n)) {
                        out.extend([(spot(i), spot(n)); WELD_MIN]);
                    }
                }
            }
        }
    }
    out.sort();
    out
}

/// The eyes where a man's are in the head's frame (`voxels::eye_cells`,
/// which the sight and the eyes' state read), each facing out: nothing in
/// front of it.
fn set_eyes(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    let o = cell_of(body_pivot(HEAD));
    for (eye, tissue) in [(0u8, Tissue::EyeLeft), (1u8, Tissue::EyeRight)] {
        for &(x, y, z) in eye_cells(eye) {
            let c = [i32::from(x), i32::from(y), i32::from(z)];
            rest.insert(step(o, c), (HEAD, c, tissue));
            for dz in 1..4 {
                let f = [c[0], c[1], c[2] + dz];
                let r = step(o, f);
                if rest.get(&r).is_some_and(|e| e.0 == HEAD) {
                    rest.remove(&r);
                }
            }
        }
    }
}

fn inner(t: Tissue) -> bool {
    !matches!(t, Tissue::Skin | Tissue::Fat | Tissue::EyeLeft | Tissue::EyeRight)
}

/// Every part's flesh joined to the trunk's in the rest grid: a group of
/// inner cells (not skin or fat) not face-joined to the largest is joined
/// by the shortest line through free cells, or its own part's, each laid
/// as its part's muscle.
fn join_flesh(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    loop {
        let groups = groups(rest, |t| inner(t));
        if groups.len() <= 1 {
            return;
        }
        let main: BTreeSet<Cell> = groups[0].iter().copied().collect();
        let g = &groups[1];
        // its part: the most of its cells'
        let mut count: HashMap<PartIx, usize> = HashMap::new();
        for c in g {
            *count.entry(rest[c].0).or_insert(0) += 1;
        }
        let part = count.into_iter().max_by_key(|&(p, n)| (n, std::cmp::Reverse(p))).map(|(p, _)| p).expect("a group has cells");
        let passable = |c: &Cell, rest: &BTreeMap<Cell, (PartIx, Cell, Tissue)>| match rest.get(c) {
            None => true,
            Some(e) => e.0 == part,
        };
        let path = shortest(g, |c| FACES.iter().any(|&d| main.contains(&step(*c, d))), |c| passable(c, rest), 60)
            .expect("a dog's part lies within 60 cells of its trunk");
        let o = cell_of(body_pivot(part));
        for c in path {
            let local = [c[0] - o[0], c[1] - o[1], c[2] - o[2]];
            rest.insert(c, (part, local, Tissue::Muscle));
        }
    }
}

/// A nerve cell in every part that holds nerve (`Part::nerve`) and was
/// sculpted none (the head's stem, a thin pastern's): its inner cell
/// nearest its pivot.
fn seed_nerves(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    for (ix, part) in crate::anatomy::PARTS.iter().enumerate() {
        let ix = ix as PartIx;
        if !part.nerve || rest.values().any(|e| e.0 == ix && e.2 == Tissue::Nerve) {
            continue;
        }
        let near = rest
            .iter()
            .filter(|(_, e)| e.0 == ix && inner(e.2) && !matches!(e.2, Tissue::Brain))
            .min_by_key(|(_, e)| (e.1[0].pow(2) + e.1[1].pow(2) + e.1[2].pow(2), e.1))
            .map(|(c, _)| *c);
        if let Some(c) = near {
            rest.get_mut(&c).expect("the nearest cell is the body's").2 = Tissue::Nerve;
        }
    }
}

/// Every nerve joined to the brain, face to face in the rest grid, by the
/// shortest line through inner cells (laid as nerve, each its own part's).
fn join_nerves(rest: &mut BTreeMap<Cell, (PartIx, Cell, Tissue)>) {
    loop {
        let reached = flood(rest);
        let loose: Vec<Cell> = rest.iter().filter(|(c, e)| e.2 == Tissue::Nerve && !reached.contains(*c)).map(|(c, _)| *c).collect();
        let Some(&seed) = loose.first() else { return };
        // the loose nerve's whole group
        let nerve: BTreeSet<Cell> = loose.iter().copied().collect();
        let mut group = vec![seed];
        let mut seen: BTreeSet<Cell> = [seed].into();
        let mut i = 0;
        while i < group.len() {
            for d in FACES {
                let n = step(group[i], d);
                if nerve.contains(&n) && seen.insert(n) {
                    group.push(n);
                }
            }
            i += 1;
        }
        let path = shortest(&group, |c| FACES.iter().any(|&d| reached.contains(&step(*c, d))), |c| rest.get(c).is_some_and(|e| inner(e.2)), 400)
            .expect("every dog nerve can reach the brain through flesh");
        for c in path {
            let e = rest.get_mut(&c).expect("a path cell is the body's");
            if !matches!(e.2, Tissue::Brain) {
                e.2 = Tissue::Nerve;
            }
        }
    }
}

/// The cells the signal reaches from the brain, face to face through
/// nerve (`strike::signal_through`'s flood).
fn flood(rest: &BTreeMap<Cell, (PartIx, Cell, Tissue)>) -> BTreeSet<Cell> {
    let conducts = |c: &Cell| rest.get(c).is_some_and(|e| matches!(e.2, Tissue::Nerve | Tissue::Brain));
    let mut q: VecDeque<Cell> = rest.iter().filter(|(_, e)| e.2 == Tissue::Brain).map(|(c, _)| *c).collect();
    let mut seen: BTreeSet<Cell> = q.iter().copied().collect();
    while let Some(c) = q.pop_front() {
        for d in FACES {
            let n = step(c, d);
            if conducts(&n) && seen.insert(n) {
                q.push_back(n);
            }
        }
    }
    seen
}

/// The face-joined groups of cells whose tissue passes `keep`, largest
/// first.
fn groups(rest: &BTreeMap<Cell, (PartIx, Cell, Tissue)>, keep: impl Fn(Tissue) -> bool) -> Vec<Vec<Cell>> {
    let mut left: BTreeSet<Cell> = rest.iter().filter(|(_, e)| keep(e.2)).map(|(c, _)| *c).collect();
    let mut out = Vec::new();
    while let Some(&s) = left.iter().next() {
        left.remove(&s);
        let mut g = vec![s];
        let mut i = 0;
        while i < g.len() {
            for d in FACES {
                let n = step(g[i], d);
                if left.remove(&n) {
                    g.push(n);
                }
            }
            i += 1;
        }
        out.push(g);
    }
    out.sort_by(|a, b| b.len().cmp(&a.len()).then(a[0].cmp(&b[0])));
    out
}

/// The shortest face-to-face line of cells from beside `from` to a cell
/// where `done` holds, through cells where `pass` holds (not counting
/// `from`'s own), at most `max` long: the cells to lay, `from`'s left out.
fn shortest(from: &[Cell], done: impl Fn(&Cell) -> bool, pass: impl Fn(&Cell) -> bool, max: usize) -> Option<Vec<Cell>> {
    let start: BTreeSet<Cell> = from.iter().copied().collect();
    if from.iter().any(&done) {
        return Some(Vec::new());
    }
    let mut back: HashMap<Cell, Option<Cell>> = HashMap::new();
    let mut q: VecDeque<(Cell, usize)> = VecDeque::new();
    for &c in from {
        back.insert(c, None);
        q.push_back((c, 0));
    }
    while let Some((c, n)) = q.pop_front() {
        if n >= max {
            continue;
        }
        for d in FACES {
            let nb = step(c, d);
            if back.contains_key(&nb) || !pass(&nb) {
                continue;
            }
            back.insert(nb, Some(c));
            if done(&nb) {
                let mut path = vec![nb];
                let mut at = c;
                while !start.contains(&at) {
                    path.push(at);
                    at = back[&at].expect("a path leads back to its start");
                }
                return Some(path);
            }
            q.push_back((nb, n + 1));
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The dog has every vital tissue, its parts all hold voxels, its
    /// flesh is one piece in the rest grid, and its signal reaches every
    /// part that holds nerve.
    #[test]
    fn the_dog_is_whole_and_wired() {
        whole_and_wired(&fill(), crate::creature::DOG);
    }

    /// (Slice 5) The deer, sculpted the dog's way, the same.
    #[test]
    fn the_deer_is_whole_and_wired() {
        whole_and_wired(&fill_of(crate::creature::DEER), crate::creature::DEER);
    }

    fn whole_and_wired(f: &[Fill; 16], kind: u8) {
        let n: usize = f.iter().map(Vec::len).sum();
        let count = |t: Tissue| f.iter().flatten().filter(|(_, x)| *x == t).count();
        eprintln!("dog voxels {n}: per part {:?}", f.iter().map(Vec::len).collect::<Vec<_>>());
        for t in [Tissue::Brain, Tissue::Heart, Tissue::Lung, Tissue::EyeLeft, Tissue::EyeRight, Tissue::Bone, Tissue::Nerve, Tissue::Intestine, Tissue::Artery] {
            assert!(count(t) > 0, "no {t:?}");
        }
        assert!(f.iter().all(|p| !p.is_empty()));
        let mut cells = Vec::new();
        for (ix, p) in f.iter().enumerate() {
            let o = cell_of(body_pivot(ix as PartIx));
            for &((x, y, z), t) in p {
                let key = crate::schema::VoxelKey { body: 1, part: ix as PartIx, x, y, z };
                let row = crate::schema::VoxelRow { tissue: t, state: crate::schema::VoxelState::Intact, mark: 0 };
                cells.push((key, row, [o[0] + i32::from(x), o[1] + i32::from(y), o[2] + i32::from(z)]));
            }
        }
        let signal = crate::strike::signal_through(&cells, Tissue::Nerve);
        assert!(signal.iter().all(|&s| s), "{signal:?}");
        // (and the structural walk keeps it whole)
        let cells: Vec<crate::sever::Cell> = cells.into_iter().map(|(key, row, at)| crate::sever::Cell { key, row, at }).collect();
        let mut s = crate::sever::split_with(&cells, crate::sever::Anchor::Part(HIPS), 3, 6, &|_| true);
        crate::sever::weld(&cells, &mut s, welds(kind));
        let loose = s.free.iter().map(Vec::len).sum::<usize>() + s.crumbs.len();
        assert_eq!(loose, 0, "loose lumps {:?}, crumbs {}", s.free.iter().map(Vec::len).collect::<Vec<_>>(), s.crumbs.len());
    }
}

