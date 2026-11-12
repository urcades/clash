//! Fills one part's shape with tissue-typed voxels.
//!
//! A voxel at integer `(x, y, z)` occupies the 25 mm cube centred at
//! `(x, y, z) × 25 mm` in the part's frame, and belongs to the part when
//! that centre lies inside the shape.

use std::collections::VecDeque;

use crate::anatomy::{Part, Shape};
use crate::schema::Tissue;

pub const VOXEL_MM: i32 = 25;

pub const TISSUES: [Tissue; 10] = [
    Tissue::Skin,
    Tissue::Fat,
    Tissue::Muscle,
    Tissue::Bone,
    Tissue::Nerve,
    Tissue::Brain,
    Tissue::Heart,
    Tissue::Lung,
    Tissue::Gut,
    Tissue::Armor,
];

/// The lowercase name used as a paperdoll element's `type` and `id`.
pub fn tissue_name(tissue: Tissue) -> &'static str {
    match tissue {
        Tissue::Skin => "skin",
        Tissue::Fat => "fat",
        Tissue::Muscle => "muscle",
        Tissue::Bone => "bone",
        Tissue::Nerve => "nerve",
        Tissue::Brain => "brain",
        Tissue::Heart => "heart",
        Tissue::Lung => "lung",
        Tissue::Gut => "gut",
        Tissue::Armor => "armor",
    }
}

pub fn tissue_named(name: &str) -> Option<Tissue> {
    TISSUES.into_iter().find(|&t| tissue_name(t) == name)
}

/// Every voxel of the part with its tissue, sorted by coordinate.
///
/// Depth `d` counts face steps in from the shape's surface (d = 0 is a
/// voxel with a missing face-neighbour). Skin at d = 0 and Muscle deeper
/// (Fat at d = 1 only in the torso and hips), with these exceptions,
/// first match wins:
/// - limbs, neck, hands, fingers, feet: the bone core (voxels within
///   20 mm, or 12 mm for hands, fingers and feet, of the long axis) and,
///   if `nerve`, the column just behind it (−z) take any depth, Skin
///   included: thin parts would otherwise be skin through and through.
///   This is a recorded design decision: bone and nerve may show at the
///   surface of thin parts. A capsule's axis is the segment between its
///   cap centres, so its rounded ends stay skin.
/// - head: d = 1 is Bone (skull), deeper is Brain.
/// - torso: the spine (a Nerve column two voxels in from the back, Bone
///   either side) from d = 1; Bone ribs at d = 2 in the upper two thirds;
///   inside them Heart, then Lungs, then Gut below y = 260 mm.
/// - hips: Bone within 40 mm of the x axis from d = 1; Gut inside.
pub fn fill(part: &Part) -> Fill {
    let grid = Grid::of(part);
    let rule = Rule::of(part, &grid);
    let mut out = Vec::new();
    for x in grid.lo[0]..=grid.hi[0] {
        for y in grid.lo[1]..=grid.hi[1] {
            for z in grid.lo[2]..=grid.hi[2] {
                let v = [x, y, z];
                if let Some(d) = grid.depth(v) {
                    out.push(((x as i16, y as i16, z as i16), rule.tissue(&grid, v, d)));
                }
            }
        }
    }
    out
}

/// The part's voxels in a dense box one voxel larger than the shape on
/// every side, with each voxel's depth (`None` outside the shape).
struct Grid {
    lo: [i32; 3],
    hi: [i32; 3],
    dims: [usize; 3],
    depth: Vec<Option<u32>>,
}

impl Grid {
    fn of(part: &Part) -> Grid {
        let extent = match part.shape {
            Shape::Capsule { rx, rz, len } => [rx, len / 2, rz],
            Shape::Ellipsoid { rx, ry, rz } => [rx, ry, rz],
            Shape::Box { hx, hy, hz } => [hx, hy, hz],
        };
        let mut lo = [0; 3];
        let mut hi = [0; 3];
        let mut dims = [0; 3];
        for a in 0..3 {
            lo[a] = (part.centre[a] - extent[a]).div_euclid(VOXEL_MM) - 1;
            hi[a] = (part.centre[a] + extent[a]).div_euclid(VOXEL_MM) + 2;
            dims[a] = (hi[a] - lo[a] + 1) as usize;
        }
        let mut grid = Grid {
            lo,
            hi,
            dims,
            depth: vec![None; dims[0] * dims[1] * dims[2]],
        };

        // breadth-first from every outside voxel: depth = steps to the outside - 1
        let inside: Vec<bool> = (0..grid.depth.len())
            .map(|i| {
                let v = grid.at(i);
                contains(
                    part.shape,
                    [0, 1, 2].map(|a| v[a] * VOXEL_MM - part.centre[a]),
                )
            })
            .collect();
        let mut queue: VecDeque<(usize, i64)> = (0..inside.len())
            .filter(|&i| !inside[i])
            .map(|i| (i, -1))
            .collect();
        while let Some((i, d)) = queue.pop_front() {
            for n in neighbours(grid.at(i)) {
                if let Some(j) = grid.index(n)
                    && inside[j]
                    && grid.depth[j].is_none()
                {
                    grid.depth[j] = Some((d + 1) as u32);
                    queue.push_back((j, d + 1));
                }
            }
        }
        grid
    }

    fn index(&self, v: [i32; 3]) -> Option<usize> {
        let mut i = 0;
        for (a, &c) in v.iter().enumerate() {
            if c < self.lo[a] || c > self.hi[a] {
                return None;
            }
            i = i * self.dims[a] + (c - self.lo[a]) as usize;
        }
        Some(i)
    }

    fn at(&self, mut i: usize) -> [i32; 3] {
        let mut v = [0; 3];
        for a in (0..3).rev() {
            v[a] = self.lo[a] + (i % self.dims[a]) as i32;
            i /= self.dims[a];
        }
        v
    }

    fn depth(&self, v: [i32; 3]) -> Option<u32> {
        self.index(v).and_then(|i| self.depth[i])
    }
}

/// The six face-neighbours of a voxel.
fn neighbours([x, y, z]: [i32; 3]) -> [[i32; 3]; 6] {
    [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y + 1, z],
        [x, y - 1, z],
        [x, y, z + 1],
        [x, y, z - 1],
    ]
}

/// The y radius of a capsule's end caps.
fn cap_ry(rx: i32, rz: i32) -> i32 {
    rx.max(rz)
}

/// How far a capsule's cap centres sit from its centre along y: the caps
/// fit inside its total length, and meet at the centre when it is shorter
/// than their diameter.
fn cap_offset(rx: i32, rz: i32, len: i32) -> i32 {
    (len / 2 - cap_ry(rx, rz)).max(0)
}

/// Whether a point `p` (mm, relative to the shape's centre) is inside.
fn contains(shape: Shape, p: [i32; 3]) -> bool {
    match shape {
        Shape::Box { hx, hy, hz } => p[0].abs() <= hx && p[1].abs() <= hy && p[2].abs() <= hz,
        Shape::Ellipsoid { rx, ry, rz } => in_ellipsoid(p, [rx, ry, rz]),
        Shape::Capsule { rx, rz, len } => {
            let h = cap_offset(rx, rz, len);
            let off = p[1] - p[1].clamp(-h, h);
            p[1].abs() <= len / 2 && in_ellipsoid([p[0], off, p[2]], [rx, cap_ry(rx, rz), rz])
        }
    }
}

/// (x/rx)² + (y/ry)² + (z/rz)² ≤ 1, in exact integer arithmetic.
fn in_ellipsoid(p: [i32; 3], r: [i32; 3]) -> bool {
    let [x, y, z] = p.map(i128::from);
    let [a, b, c] = r.map(|v| i128::from(v) * i128::from(v));
    x * x * b * c + y * y * a * c + z * z * a * b <= a * b * c
}

fn distance_sq(a: [i32; 3], b: [i32; 3]) -> i64 {
    (0..3).map(|i| i64::from(a[i] - b[i]).pow(2)).sum()
}

/// The tissue rules of one part.
enum Rule {
    /// Bone core along the long axis (from `from` to `to`, mm in the part
    /// frame) and, with `nerve`, a nerve column just behind it.
    Limb {
        from: [i32; 3],
        to: [i32; 3],
        bone_mm: i32,
        nerve: bool,
    },
    Head,
    Torso {
        centre: [i32; 3],
        hy: i32,
        spine_z: i32,
        nerve: bool,
    },
    Hips {
        centre: [i32; 3],
    },
}

const HEART: ([i32; 3], i32) = ([20, 380, 20], 45);
const LUNGS: [[i32; 3]; 2] = [[85, 370, 0], [-85, 370, 0]];
const LUNG_RADII: [i32; 3] = [55, 90, 60];
const GUT_BELOW_MM: i32 = 260;
const PELVIS_MM: i32 = 40;

impl Rule {
    fn of(part: &Part, grid: &Grid) -> Rule {
        let c = part.centre;
        match (part.id, part.shape) {
            ("head", _) => Rule::Head,
            ("torso", Shape::Box { hy, .. }) => {
                let back = (grid.lo[2]..=grid.hi[2])
                    .find(|&z| grid.depth([0, c[1] / VOXEL_MM, z]).is_some())
                    .expect("the torso has voxels on its centre line");
                Rule::Torso {
                    centre: c,
                    hy,
                    spine_z: back + 2,
                    nerve: part.nerve,
                }
            }
            ("hips", _) => Rule::Hips { centre: c },
            (id, shape) => {
                let small = ["hand", "fingers", "foot"].iter().any(|s| id.ends_with(s));
                let half = match shape {
                    Shape::Capsule { rx, rz, len } => [0, cap_offset(rx, rz, len), 0],
                    Shape::Ellipsoid { rx, ry, rz } => long_axis([rx, ry, rz]),
                    Shape::Box { hx, hy, hz } => long_axis([hx, hy, hz]),
                };
                Rule::Limb {
                    from: [0, 1, 2].map(|a| c[a] - half[a]),
                    to: [0, 1, 2].map(|a| c[a] + half[a]),
                    bone_mm: if small { 12 } else { 20 },
                    nerve: part.nerve,
                }
            }
        }
    }

    fn tissue(&self, grid: &Grid, v: [i32; 3], d: u32) -> Tissue {
        let mm = v.map(|c| c * VOXEL_MM);
        match *self {
            Rule::Limb {
                from,
                to,
                bone_mm,
                nerve,
            } => {
                let bone = |v: [i32; 3]| {
                    grid.depth(v).is_some()
                        && segment_distance_sq(v.map(|c| c * VOXEL_MM), from, to)
                            <= i64::from(bone_mm).pow(2)
                };
                if bone(v) {
                    Tissue::Bone
                } else if nerve && bone([v[0], v[1], v[2] + 1]) {
                    Tissue::Nerve
                } else {
                    layers(d)
                }
            }
            Rule::Head => match d {
                0 => Tissue::Skin,
                1 => Tissue::Bone,
                _ => Tissue::Brain,
            },
            Rule::Torso {
                centre,
                hy,
                spine_z,
                nerve,
            } => {
                let spine = nerve && v[2] == spine_z && v[0].abs() <= 1;
                let upper = 3 * (mm[1] - (centre[1] - hy)) >= 2 * hy;
                if d == 0 {
                    Tissue::Skin
                } else if spine {
                    if v[0] == 0 {
                        Tissue::Nerve
                    } else {
                        Tissue::Bone
                    }
                } else if d == 1 {
                    Tissue::Fat
                } else if d == 2 && upper {
                    Tissue::Bone
                } else if distance_sq(mm, HEART.0) <= i64::from(HEART.1).pow(2) {
                    Tissue::Heart
                } else if LUNGS
                    .iter()
                    .any(|&l| in_ellipsoid([0, 1, 2].map(|a| mm[a] - l[a]), LUNG_RADII))
                {
                    Tissue::Lung
                } else if mm[1] < GUT_BELOW_MM {
                    Tissue::Gut
                } else {
                    Tissue::Muscle
                }
            }
            Rule::Hips { centre } => {
                let rod = distance_sq([0, mm[1], mm[2]], [0, centre[1], centre[2]])
                    <= i64::from(PELVIS_MM).pow(2);
                match d {
                    0 => Tissue::Skin,
                    _ if rod => Tissue::Bone,
                    1 => Tissue::Fat,
                    _ => Tissue::Gut,
                }
            }
        }
    }
}

/// Outside the trunk: Skin over Muscle, no fat layer.
fn layers(d: u32) -> Tissue {
    if d == 0 { Tissue::Skin } else { Tissue::Muscle }
}

/// Half the long axis as a vector: the largest half-extent, ties going to y.
fn long_axis(h: [i32; 3]) -> [i32; 3] {
    let a = if h[1] >= h[0] && h[1] >= h[2] {
        1
    } else if h[2] >= h[0] {
        2
    } else {
        0
    };
    let mut half = [0; 3];
    half[a] = h[a];
    half
}

/// Squared distance from `p` to the segment `a`–`b`, in mm² (floored).
fn segment_distance_sq(p: [i32; 3], a: [i32; 3], b: [i32; 3]) -> i64 {
    let ab = [0, 1, 2].map(|i| i64::from(b[i] - a[i]));
    let ap = [0, 1, 2].map(|i| i64::from(p[i] - a[i]));
    let len_sq: i64 = ab.iter().map(|c| c * c).sum();
    let t_num: i64 = (0..3).map(|i| ab[i] * ap[i]).sum();
    if len_sq == 0 || t_num <= 0 {
        return distance_sq(p, a);
    }
    if t_num >= len_sq {
        return distance_sq(p, b);
    }
    // |ap|² - (ap·ab)²/|ab|²
    let ap_sq: i64 = ap.iter().map(|c| c * c).sum();
    ap_sq - (i128::from(t_num).pow(2) / i128::from(len_sq)) as i64
}

pub type Fill = Vec<((i16, i16, i16), Tissue)>;

/// The tissues in a part's fill, outermost first (`Tissue` order).
pub fn tissues_in(fill: &Fill) -> Vec<Tissue> {
    let mut present: Vec<Tissue> = fill.iter().map(|(_, t)| *t).collect();
    present.sort();
    present.dedup();
    present
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;
    use crate::anatomy::{PARTS, part_ix};

    fn has(part: &Part, tissue: Tissue) -> bool {
        fill(part).iter().any(|(_, t)| *t == tissue)
    }

    #[test]
    fn fill_is_deterministic() {
        for p in &PARTS {
            let first = fill(p);
            assert_eq!(first, fill(p), "{}", p.id);
            let mut sorted = first.clone();
            sorted.sort();
            sorted.dedup_by_key(|(c, _)| *c);
            assert_eq!(first, sorted, "{} is sorted with unique coordinates", p.id);
        }
    }

    #[test]
    fn every_part_has_skin_and_bone() {
        for p in &PARTS {
            assert!(has(p, Tissue::Skin), "{} has skin", p.id);
            assert!(has(p, Tissue::Bone), "{} has bone", p.id);
        }
    }

    #[test]
    fn nerve_presence_follows_flag() {
        for p in &PARTS {
            assert_eq!(has(p, Tissue::Nerve), p.nerve, "{}", p.id);
        }
    }

    #[test]
    fn organs_are_where_expected() {
        let head = &PARTS[part_ix("head").unwrap() as usize];
        let torso = &PARTS[part_ix("torso").unwrap() as usize];
        assert!(has(head, Tissue::Brain));
        for organ in [Tissue::Heart, Tissue::Lung, Tissue::Gut] {
            assert!(has(torso, organ), "torso has {organ:?}");
        }
        for p in PARTS.iter().filter(|p| p.id != "head" && p.id != "torso") {
            for organ in [Tissue::Brain, Tissue::Heart, Tissue::Lung] {
                assert!(!has(p, organ), "{} has no {organ:?}", p.id);
            }
        }
        for p in PARTS.iter().filter(|p| p.id != "head") {
            assert!(!has(p, Tissue::Brain), "{} has no brain", p.id);
        }
    }

    #[test]
    fn surface_is_skin() {
        let leg = fill(&PARTS[part_ix("left-leg").unwrap() as usize]);
        let at: BTreeMap<(i16, i16, i16), Tissue> = leg.iter().copied().collect();
        let mut surface = 0;
        for (&(x, y, z), &tissue) in &at {
            let neighbours = [
                (x + 1, y, z),
                (x - 1, y, z),
                (x, y + 1, z),
                (x, y - 1, z),
                (x, y, z + 1),
                (x, y, z - 1),
            ];
            if neighbours.iter().any(|n| !at.contains_key(n)) {
                surface += 1;
                assert_eq!(tissue, Tissue::Skin, "surface voxel {:?}", (x, y, z));
            }
        }
        assert!(surface > 0);
        assert!(
            at.values().any(|t| *t != Tissue::Skin),
            "the leg has an inside"
        );
    }

    #[test]
    fn body_size_is_in_range() {
        let total: usize = PARTS.iter().map(|p| fill(p).len()).sum();
        assert!((4000..=9000).contains(&total), "{total} voxels");
    }

    #[test]
    fn fat_only_in_trunk() {
        for p in &PARTS {
            let trunk = p.id == "torso" || p.id == "hips";
            assert_eq!(has(p, Tissue::Fat), trunk, "{}", p.id);
        }
    }

    #[test]
    fn brain_is_substantial() {
        let head = fill(&PARTS[part_ix("head").unwrap() as usize]);
        let brain = head.iter().filter(|(_, t)| *t == Tissue::Brain).count();
        assert!(brain >= 50, "{brain} brain voxels");
    }

    #[test]
    fn limbs_have_muscle() {
        let limbs = [
            "upper-left-arm",
            "lower-left-arm",
            "left-leg",
            "upper-right-arm",
            "lower-right-arm",
            "right-leg",
        ];
        for id in limbs {
            assert!(
                has(&PARTS[part_ix(id).unwrap() as usize], Tissue::Muscle),
                "{id} has muscle"
            );
        }
        let muscle: usize = PARTS
            .iter()
            .map(|p| fill(p).iter().filter(|(_, t)| *t == Tissue::Muscle).count())
            .sum();
        assert!(muscle >= 800, "{muscle} muscle voxels");
    }

    #[test]
    fn tissue_names_round_trip() {
        let names: BTreeSet<&str> = TISSUES.iter().map(|&t| tissue_name(t)).collect();
        assert_eq!(names.len(), TISSUES.len());
        for t in TISSUES {
            assert_eq!(tissue_named(tissue_name(t)), Some(t));
        }
        assert_eq!(tissue_named("plasma"), None);
    }
}
