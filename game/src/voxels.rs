//! The sculpted body as tissue-typed voxels, divided among the 16 parts.
//!
//! Body-space grid cell `c` is the `VOXEL_MM` cube centred at
//! `(c.x × V, c.y × V + GRID_Y0, c.z × V)` mm (V = `VOXEL_MM`; floor y = 0,
//! so the lowest row rests on it). Every part pivot is a cell centre, so a
//! voxel's coordinates in its part's frame are integers, and the client
//! draws it as a cube centred at those × `VOXEL_MM` from the pivot.
//!
//! Generation: sample the skin of [`sculpt`] at cell centres; lay
//! face-connected chains of Bone along each limb and of Nerve from the brain
//! down the cord and limbs, only through cells that can be buried by making
//! cells within half a voxel of the skin solid, and make them so; shield the
//! cord with Bone behind it; measure depth in body space; give each cell to
//! a part by region ([`part_at`]) and a tissue ([`tissue_at`]). Left and
//! right are mirrored throughout.

use std::cmp::Reverse;
use std::collections::{BinaryHeap, VecDeque};
use std::sync::OnceLock;

use crate::anatomy::{self, body_pivot};
use crate::schema::{PartIx, Tissue};
use crate::sculpt::{self, Point};

pub const VOXEL_MM: i32 = 20;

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

/// One part's voxels in its own frame with their tissues, sorted by
/// coordinate.
pub type Fill = Vec<((i16, i16, i16), Tissue)>;

/// The tissues in a part's fill, outermost first (`Tissue` order).
pub fn tissues_in(fill: &Fill) -> Vec<Tissue> {
    let mut present: Vec<Tissue> = fill.iter().map(|(_, t)| *t).collect();
    present.sort();
    present.dedup();
    present
}

/// Every part's voxels, in `PARTS` order. Generated once (deterministic).
pub fn fills() -> &'static [Fill; 16] {
    static FILLS: OnceLock<[Fill; 16]> = OnceLock::new();
    FILLS.get_or_init(generate)
}

/// The y of the centre of the lowest row of cells: half a voxel (rounded
/// down to whole mm), so the soles rest on the floor. Cell `c` is centred
/// at `(c.x × V, c.y × V + GRID_Y0, c.z × V)` mm, V = `VOXEL_MM`.
pub const GRID_Y0: i32 = VOXEL_MM / 2;

/// The grid cell centred at a body-space point that is on the grid.
pub fn cell_of(mm: [i32; 3]) -> [i32; 3] {
    let c = [mm[0], mm[1] - GRID_Y0, mm[2]];
    debug_assert!(
        c.iter().all(|v| v % VOXEL_MM == 0),
        "{mm:?} is off the grid"
    );
    c.map(|v| v.div_euclid(VOXEL_MM))
}

/// Every voxel as (part, body-space grid cell, tissue), read back from
/// [`fills`] through the pivots, for tests that look at the whole body.
#[cfg(test)]
pub(crate) fn placed() -> Vec<(PartIx, [i32; 3], Tissue)> {
    let mut out = Vec::new();
    for (ix, f) in fills().iter().enumerate() {
        let ix = ix as PartIx;
        let o = cell_of(body_pivot(ix));
        for &((x, y, z), t) in f {
            let c = [
                o[0] + i32::from(x),
                o[1] + i32::from(y),
                o[2] + i32::from(z),
            ];
            out.push((ix, c, t));
        }
    }
    out
}

type Cell = [i32; 3];

/// A dense box of body-space cells around [`sculpt::BOUNDS_MM`], one cell
/// of margin on every side.
struct Grid {
    lo: Cell,
    dims: [usize; 3],
}

impl Grid {
    fn new() -> Grid {
        let mut lo = [0; 3];
        let mut dims = [0; 3];
        for (a, [min, max]) in sculpt::BOUNDS_MM.into_iter().enumerate() {
            lo[a] = min.div_euclid(VOXEL_MM) - 1;
            dims[a] = (max.div_euclid(VOXEL_MM) + 2 - lo[a] + 1) as usize;
        }
        Grid { lo, dims }
    }

    fn len(&self) -> usize {
        self.dims.iter().product()
    }

    fn index(&self, c: Cell) -> Option<usize> {
        let mut i = 0;
        for ((v, lo), dim) in c.into_iter().zip(self.lo).zip(self.dims) {
            let k = usize::try_from(v - lo).ok().filter(|&k| k < dim)?;
            i = i * dim + k;
        }
        Some(i)
    }

    fn cell(&self, mut i: usize) -> Cell {
        let mut c = [0; 3];
        for a in (0..3).rev() {
            c[a] = self.lo[a] + (i % self.dims[a]) as i32;
            i /= self.dims[a];
        }
        c
    }
}

/// The cell whose centre is nearest a point in mm.
fn nearest(mm: [i32; 3]) -> Cell {
    let at = |v: i32| (f64::from(v) / f64::from(VOXEL_MM)).round() as i32;
    [at(mm[0]), at(mm[1] - GRID_Y0), at(mm[2])]
}

/// A cell's centre in mm.
fn centre_mm(c: Cell) -> [i32; 3] {
    [c[0] * VOXEL_MM, c[1] * VOXEL_MM + GRID_Y0, c[2] * VOXEL_MM]
}

fn centre(c: Cell) -> Point {
    centre_mm(c).map(f64::from)
}

fn around([x, y, z]: Cell) -> [Cell; 6] {
    [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y + 1, z],
        [x, y - 1, z],
        [x, y, z + 1],
        [x, y, z - 1],
    ]
}

fn mirror([x, y, z]: Cell) -> Cell {
    [-x, y, z]
}

/// Distance in mm from `p` to the polyline through `line`.
fn to_line(p: Point, line: &[[i32; 3]]) -> f64 {
    line.windows(2)
        .map(|w| {
            let (a, b) = (sculpt::at(w[0]), sculpt::at(w[1]));
            let ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
            let dot = |u: Point, v: Point| u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
            let t = (dot(pa, ba) / dot(ba, ba)).clamp(0.0, 1.0);
            let d = [pa[0] - ba[0] * t, pa[1] - ba[1] * t, pa[2] - ba[2] * t];
            dot(d, d).sqrt()
        })
        .fold(f64::INFINITY, f64::min)
}

/// A face-connected chain of cells along `line`: the cheapest path from
/// any of `from` to the allowed cell nearest the line's end, through cells
/// near the line (cost grows with the square of the distance from it),
/// never through cells `allowed` rejects.
fn chain(
    grid: &Grid,
    line: &[[i32; 3]],
    from: &[Cell],
    allowed: impl Fn(Cell) -> bool,
) -> Vec<Cell> {
    let v = f64::from(VOXEL_MM);
    let reach = (2.5 * v).max(40.0);
    let near = |c: Cell| to_line(centre(c), line);
    let free = |c: Cell| grid.index(c).is_some() && allowed(c) && near(c) <= reach;
    let end = sculpt::at(line[line.len() - 1]);
    let target = nearest(line[line.len() - 1]);
    let span = (reach / v).ceil() as i32 + 1;
    let mut best: Option<(i64, Cell)> = None;
    for dx in -span..=span {
        for dy in -span..=span {
            for dz in -span..=span {
                let c = [target[0] + dx, target[1] + dy, target[2] + dz];
                if free(c) {
                    let p = centre(c);
                    let d2 = (0..3)
                        .map(|a| (p[a] - end[a]) * (p[a] - end[a]))
                        .sum::<f64>() as i64;
                    if best.is_none_or(|b| (d2, c) < b) {
                        best = Some((d2, c));
                    }
                }
            }
        }
    }
    let target = best.expect("a free cell near the chain's end").1;

    let mut cost = vec![u32::MAX; grid.len()];
    let mut came = vec![usize::MAX; grid.len()];
    let mut heap = BinaryHeap::new();
    for &c in from {
        let i = grid.index(c).expect("chain sources are on the grid");
        cost[i] = 0;
        heap.push(Reverse((0, i)));
    }
    while let Some(Reverse((k, i))) = heap.pop() {
        if k > cost[i] {
            continue;
        }
        let c = grid.cell(i);
        if c == target {
            let mut out = vec![c];
            let mut j = i;
            while came[j] != usize::MAX {
                j = came[j];
                out.push(grid.cell(j));
            }
            out.reverse();
            return out;
        }
        for n in around(c) {
            if !free(n) {
                continue;
            }
            let j = grid.index(n).expect("free cells are on the grid");
            let off = near(n) / v;
            let step = 16 + (16.0 * off * off) as u32;
            if k + step < cost[j] {
                cost[j] = k + step;
                came[j] = i;
                heap.push(Reverse((k + step, j)));
            }
        }
    }
    let reached = (0..grid.len())
        .filter(|&i| cost[i] != u32::MAX)
        .map(|i| centre_mm(grid.cell(i)))
        .min_by_key(|c| {
            let e = centre_mm(target);
            (0..3).map(|a| (c[a] - e[a]) * (c[a] - e[a])).sum::<i32>()
        });
    panic!(
        "no chain along {line:?}: got as far as {reached:?}, not {:?}",
        centre_mm(target)
    )
}

/// Marks `cells` and their mirror images.
fn mark_mirrored(grid: &Grid, set: &mut [bool], cells: &[Cell]) {
    for &c in cells {
        for c in [c, mirror(c)] {
            set[grid.index(c).expect("chains stay on the grid")] = true;
        }
    }
}

fn generate() -> [Fill; 16] {
    use crate::anatomy::HEAD;
    let grid = Grid::new();
    let n = grid.len();
    let sdf: Vec<f64> = (0..n).map(|i| sculpt::skin(centre(grid.cell(i)))).collect();
    let mut solid: Vec<bool> = sdf.iter().map(|&d| d <= 0.0).collect();

    // a cell may be forced solid only within half a voxel of the skin; a
    // chain may only pass where it and all six neighbours could be solid,
    // so it is always buried without bulging the surface
    let half = f64::from(VOXEL_MM) / 2.0;
    let forcible = |c: Cell| c[1] >= 0 && grid.index(c).is_some_and(|i| sdf[i] <= half);
    let buriable = |c: Cell| forcible(c) && around(c).into_iter().all(forcible);
    let behind = |c: Cell| [c[0], c[1], c[2] - 1];

    // nerves first; the bone chains then go round them, so both stay
    // whole through the narrow wrist
    let mut nerve = vec![false; n];
    // the cord, with room behind every cell for a shield of bone
    let cord = chain(&grid, &sculpt::CORD, &[nearest(sculpt::CORD[0])], |c| {
        c[0] == 0 && buriable(c) && buriable(behind(c))
    });
    mark_mirrored(&grid, &mut nerve, &cord);
    for line in [&sculpt::ARM_NERVE[..], &sculpt::LEG_NERVE[..]] {
        let branch = chain(&grid, line, &cord, buriable);
        mark_mirrored(&grid, &mut nerve, &branch);
    }
    let mut bone = vec![false; n];
    for line in [&sculpt::ARM_BONE[..], &sculpt::LEG_BONE[..]] {
        let start = [nearest(line[0])];
        let path = chain(&grid, line, &start, |c| {
            buriable(c) && !grid.index(c).is_some_and(|i| nerve[i])
        });
        mark_mirrored(&grid, &mut bone, &path);
    }
    // the spine shields the cord: bone right behind every midline nerve
    // cell below the skull, so no graze across the back reaches the cord
    for i in 0..n {
        let c = grid.cell(i);
        if nerve[i] && c[0] == 0 && part_at(c) != HEAD {
            let b = grid
                .index(behind(c))
                .expect("the cord stays inside the grid");
            if !nerve[b] {
                bone[b] = true;
            }
        }
    }

    // every chain cell gets all six neighbours, so it is never on the skin
    for i in 0..n {
        if bone[i] || nerve[i] {
            let c = grid.cell(i);
            for m in std::iter::once(c).chain(around(c)) {
                if forcible(m) {
                    solid[grid.index(m).expect("forcible cells are on the grid")] = true;
                }
            }
        }
    }
    fill_pits(&grid, &mut solid);
    let depth = depths(&grid, &solid);

    let mut fills: [Fill; 16] = Default::default();
    for i in (0..n).filter(|&i| solid[i]) {
        let c = grid.cell(i);
        let part = part_at(c);
        let d = depth[i];
        let tissue = if nerve[i] && d > 0 {
            Tissue::Nerve
        } else {
            tissue_at(part, d, centre(c), bone[i])
        };
        let o = cell_of(body_pivot(part));
        let local = [0, 1, 2].map(|a| {
            let v = c[a] - o[a];
            assert!(
                i8::try_from(v).is_ok(),
                "{} voxel coordinate {v} does not fit the wire's i8",
                anatomy::PARTS[part as usize].id
            );
            v as i16
        });
        fills[part as usize].push(((local[0], local[1], local[2]), tissue));
    }
    for f in &mut fills {
        f.sort();
    }
    fills
}

/// Fills every one-voxel pit (an empty cell walled on five or six sides,
/// such as a crease in the armpit), until none is left.
fn fill_pits(grid: &Grid, solid: &mut [bool]) {
    let walled = |solid: &[bool], c: Cell| {
        around(c)
            .into_iter()
            .filter(|&m| grid.index(m).is_some_and(|j| solid[j]))
            .count()
    };
    loop {
        let pits: Vec<usize> = (0..solid.len())
            .filter(|&i| !solid[i] && grid.cell(i)[1] >= 0 && walled(solid, grid.cell(i)) >= 5)
            .collect();
        if pits.is_empty() {
            return;
        }
        for i in pits {
            solid[i] = true;
        }
    }
}

/// Steps from each solid cell to the outside, minus one: 0 for a cell with
/// a missing face-neighbour. Measured in body space, across parts.
fn depths(grid: &Grid, solid: &[bool]) -> Vec<u32> {
    let mut depth = vec![u32::MAX; solid.len()];
    let mut queue: VecDeque<usize> = (0..solid.len()).filter(|&i| !solid[i]).collect();
    for &i in &queue {
        depth[i] = 0;
    }
    while let Some(i) = queue.pop_front() {
        for m in around(grid.cell(i)) {
            if let Some(j) = grid.index(m)
                && solid[j]
                && depth[j] == u32::MAX
            {
                depth[j] = if solid[i] { depth[i] + 1 } else { 0 };
                queue.push_back(j);
            }
        }
    }
    depth
}

// Region sizes for the part division, in mm.
/// The ball of voxels around a shoulder pivot that moves with the arm.
const SHOULDER_BALL: i32 = 62;
/// Above the shoulder pivot, everything at least this far out is arm (the
/// deltoid's cap, outside the trapezius).
const TRAPEZIUS_X: i32 = 150;
/// The ball around a hip pivot that moves with the leg; below the hip
/// pivot by more than a quarter of it, everything off the midline is leg,
/// and so is everything outside the hip pivot up to the ball's top.
const HIP_BALL: i32 = 72;
/// The armpit: below the shoulder pivot, cells at least this far out
/// (|x|, by height y) belong to the arm. Linear between the points. The
/// arm hangs against the lats just under the armpit; the line runs
/// between them.
const ARMPIT: [(i32, i32); 5] = [
    (1390, 150),
    (1310, 154),
    (1250, 176),
    (1150, 180),
    (1000, 196),
];
/// The neck is a column of this radius about this z; outside it, above
/// the neck pivot, is the torso (the trapezius).
const NECK_RADIUS: i32 = 80;
const NECK_Z: i32 = -4;
/// The skull-base cut leans: forward of the head pivot it drops by this
/// many mm per mm of z, so the jaw is head and the throat is neck.
const JAW_SLOPE: f64 = 0.5;

fn armpit_x(y: i32) -> i32 {
    let (top, bottom) = (ARMPIT[0], ARMPIT[ARMPIT.len() - 1]);
    if y >= top.0 {
        return top.1;
    }
    if y <= bottom.0 {
        return bottom.1;
    }
    let w = ARMPIT
        .windows(2)
        .find(|w| (w[1].0..=w[0].0).contains(&y))
        .expect("y is within the armpit's range");
    let ((y0, x0), (y1, x1)) = (w[0], w[1]);
    x0 + (x1 - x0) * (y0 - y) / (y0 - y1)
}

/// The part a body-space cell belongs to: by side and joint planes.
/// Arms first (a ball around the shoulder pivot; out past the trapezius
/// above it; out past the armpit below it), then legs (a ball around the
/// hip pivot; outside the hip pivot up to the ball's top; off the midline
/// below it), then head, neck, torso and hips by height. Along a limb the
/// cut is the horizontal plane through each joint pivot; the pivot's own
/// row goes to the lower part. Each part comes out as one piece
/// (`every_part_is_one_piece`).
fn part_at(c: Cell) -> PartIx {
    use crate::anatomy::{
        HEAD, HIPS, LEFT_FINGERS, LEFT_FOOT, LEFT_HAND, LEFT_LEG, LOWER_LEFT_ARM, LOWER_RIGHT_ARM,
        NECK, RIGHT_FINGERS, RIGHT_FOOT, RIGHT_HAND, RIGHT_LEG, TORSO, UPPER_LEFT_ARM,
        UPPER_RIGHT_ARM,
    };
    let [x, y, z] = centre_mm(c);
    let q = [x.abs(), y, z];
    let side = |l: PartIx, r: PartIx| if x > 0 { l } else { r };
    let below = |ix: PartIx| y <= body_pivot(ix)[1];
    let within = |ix: PartIx, r: i32| {
        let p = body_pivot(ix);
        (0..3).map(|a| (q[a] - p[a]).pow(2)).sum::<i32>() <= r * r
    };
    if x != 0 {
        let shoulder = body_pivot(UPPER_LEFT_ARM);
        let arm = if y < shoulder[1] {
            q[0] >= armpit_x(y)
        } else {
            q[0] >= TRAPEZIUS_X
        };
        if arm || within(UPPER_LEFT_ARM, SHOULDER_BALL) {
            return if below(LEFT_FINGERS) {
                side(LEFT_FINGERS, RIGHT_FINGERS)
            } else if below(LEFT_HAND) {
                side(LEFT_HAND, RIGHT_HAND)
            } else if below(LOWER_LEFT_ARM) {
                side(LOWER_LEFT_ARM, LOWER_RIGHT_ARM)
            } else {
                side(UPPER_LEFT_ARM, UPPER_RIGHT_ARM)
            };
        }
        let hip = body_pivot(LEFT_LEG);
        let outside = q[0] >= hip[0] && y <= hip[1] + HIP_BALL;
        if outside || within(LEFT_LEG, HIP_BALL) || y <= hip[1] - HIP_BALL / 4 {
            return if below(LEFT_FOOT) {
                side(LEFT_FOOT, RIGHT_FOOT)
            } else {
                side(LEFT_LEG, RIGHT_LEG)
            };
        }
    }
    let head = body_pivot(HEAD);
    if f64::from(y - head[1]) >= -JAW_SLOPE * f64::from(z - head[2]) {
        HEAD
    } else if y >= body_pivot(NECK)[1] && x * x + (z - NECK_Z).pow(2) <= NECK_RADIUS.pow(2) {
        NECK
    } else if y >= body_pivot(TORSO)[1] {
        TORSO
    } else {
        HIPS
    }
}

/// The tissue of a cell that is not on a nerve chain, from its part, its
/// depth (0 = skin) and its centre; `on_bone_chain` for bone chain cells.
/// Skin outside; the bone chains (limb bones and the cord's shield); one
/// layer of Fat under the skin in the torso and hips; then Bone, organs
/// (each only in its own part) and Muscle.
fn tissue_at(part: PartIx, depth: u32, p: Point, on_bone_chain: bool) -> Tissue {
    use crate::anatomy::{HEAD, HIPS, TORSO};
    let trunk = part == TORSO || part == HIPS;
    if depth == 0 {
        Tissue::Skin
    } else if on_bone_chain {
        Tissue::Bone
    } else if trunk && depth == 1 {
        Tissue::Fat
    } else if sculpt::bone(p) <= 0.0 {
        Tissue::Bone
    } else if part == HEAD && sculpt::brain(p) {
        Tissue::Brain
    } else if part == TORSO && sculpt::heart(p) {
        Tissue::Heart
    } else if part == TORSO && sculpt::lung(p) {
        Tissue::Lung
    } else if trunk && sculpt::gut(p) {
        Tissue::Gut
    } else {
        Tissue::Muscle
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet, VecDeque};

    use super::*;
    use crate::anatomy::{PARTS, part_ix};
    use crate::schema::PartIx;

    type Cell = [i32; 3];

    /// The body keyed by body-space cell (the last part wins on overlap;
    /// `parts_tile_the_body` checks there is none).
    fn body() -> BTreeMap<Cell, (PartIx, Tissue)> {
        placed().into_iter().map(|(p, c, t)| (c, (p, t))).collect()
    }

    fn around([x, y, z]: Cell) -> [Cell; 6] {
        [
            [x + 1, y, z],
            [x - 1, y, z],
            [x, y + 1, z],
            [x, y - 1, z],
            [x, y, z + 1],
            [x, y, z - 1],
        ]
    }

    fn ix(id: &str) -> PartIx {
        part_ix(id).unwrap()
    }

    fn has(part: &str, tissue: Tissue) -> bool {
        fills()[ix(part) as usize].iter().any(|(_, t)| *t == tissue)
    }

    fn count(tissue: Tissue) -> usize {
        placed().iter().filter(|(_, _, t)| *t == tissue).count()
    }

    #[test]
    fn fills_are_deterministic_and_sorted() {
        let first = fills();
        assert_eq!(first, fills());
        for (p, f) in PARTS.iter().zip(first) {
            let mut sorted = f.clone();
            sorted.sort();
            sorted.dedup_by_key(|(c, _)| *c);
            assert_eq!(f, &sorted, "{} is sorted with unique coordinates", p.id);
        }
    }

    #[test]
    fn parts_tile_the_body() {
        let mut owner: BTreeMap<Cell, PartIx> = BTreeMap::new();
        for (p, c, _) in placed() {
            if let Some(q) = owner.insert(c, p) {
                panic!(
                    "cell {c:?} is in both {} and {}",
                    PARTS[q as usize].id, PARTS[p as usize].id
                );
            }
        }
        for (i, p) in PARTS.iter().enumerate() {
            assert!(
                owner.values().any(|&q| q as usize == i),
                "{} has no voxels",
                p.id
            );
        }
    }

    #[test]
    fn body_is_one_piece() {
        let body = body();
        let start = *body.keys().next().unwrap();
        let mut seen = BTreeSet::from([start]);
        let mut queue = VecDeque::from([start]);
        while let Some(c) = queue.pop_front() {
            for n in around(c) {
                if body.contains_key(&n) && seen.insert(n) {
                    queue.push_back(n);
                }
            }
        }
        assert_eq!(seen.len(), body.len(), "face-connected component sizes");
    }

    #[test]
    fn surface_is_skin_everywhere() {
        let body = body();
        let mut skin = 0;
        for (&c, &(p, t)) in &body {
            let surface = around(c).iter().any(|n| !body.contains_key(n));
            assert_eq!(
                surface,
                t == Tissue::Skin,
                "{} cell {c:?} is {t:?}, surface: {surface}",
                PARTS[p as usize].id
            );
            skin += usize::from(surface);
        }
        assert!(skin > 0 && skin < body.len());
    }

    #[test]
    fn every_part_is_one_piece() {
        let body = body();
        for (i, p) in PARTS.iter().enumerate() {
            let mine: BTreeSet<Cell> = body
                .iter()
                .filter(|(_, (q, _))| *q as usize == i)
                .map(|(c, _)| *c)
                .collect();
            let mut sizes = Vec::new();
            let mut seen: BTreeSet<Cell> = BTreeSet::new();
            for &start in &mine {
                if !seen.insert(start) {
                    continue;
                }
                let mut queue = VecDeque::from([start]);
                let mut size = 0;
                while let Some(c) = queue.pop_front() {
                    size += 1;
                    for n in around(c) {
                        if mine.contains(&n) && seen.insert(n) {
                            queue.push_back(n);
                        }
                    }
                }
                sizes.push((size, start));
            }
            sizes.sort_unstable_by(|a, b| b.cmp(a));
            assert_eq!(
                sizes.len(),
                1,
                "{} has components (size, a cell) {sizes:?}",
                p.id
            );
        }
    }

    #[test]
    fn cord_is_shielded_by_bone() {
        let body = body();
        let trunk = [ix("neck"), ix("torso"), ix("hips")];
        let mut checked = 0;
        for (&[x, y, z], &(p, t)) in &body {
            if x != 0 || t != Tissue::Nerve || !trunk.contains(&p) {
                continue;
            }
            checked += 1;
            let shielded = (1..)
                .map(|k| body.get(&[x, y, z - k]))
                .take_while(Option::is_some)
                .any(|v| v.is_some_and(|(_, t)| *t == Tissue::Bone));
            assert!(
                shielded,
                "{} cord at {:?} has no bone behind it",
                PARTS[p as usize].id,
                [x, y, z]
            );
        }
        assert!(checked > 0, "there is a cord");
    }

    /// The part on the other side: left <-> right, central parts unchanged.
    fn mirror_part(p: PartIx) -> PartIx {
        let id = PARTS[p as usize].id;
        let other = if id.contains("left") {
            id.replace("left", "right")
        } else {
            id.replace("right", "left")
        };
        ix(&other)
    }

    #[test]
    fn mirror_symmetry() {
        let body = body();
        for (&[x, y, z], &(p, t)) in &body {
            let other = body.get(&[-x, y, z]);
            assert_eq!(
                other,
                Some(&(mirror_part(p), t)),
                "{} {t:?} at {:?} has no mirror image",
                PARTS[p as usize].id,
                [x, y, z]
            );
        }
    }

    #[test]
    fn nerve_reaches_the_brain() {
        let body = body();
        let conducts = |c: &Cell| {
            body.get(c)
                .is_some_and(|(_, t)| matches!(t, Tissue::Nerve | Tissue::Brain))
        };
        let mut reached: BTreeSet<Cell> = body
            .iter()
            .filter(|(_, (_, t))| *t == Tissue::Brain)
            .map(|(c, _)| *c)
            .collect();
        assert!(!reached.is_empty(), "there is a brain");
        let mut queue: VecDeque<Cell> = reached.iter().copied().collect();
        while let Some(c) = queue.pop_front() {
            for n in around(c) {
                if conducts(&n) && reached.insert(n) {
                    queue.push_back(n);
                }
            }
        }
        for part in [
            "lower-left-arm",
            "left-hand",
            "left-leg",
            "lower-right-arm",
            "right-hand",
            "right-leg",
        ] {
            assert!(
                body.iter().any(|(c, (p, t))| *p == ix(part)
                    && *t == Tissue::Nerve
                    && reached.contains(c)),
                "no nerve in {part} reaches the brain"
            );
        }
        for (c, (p, t)) in &body {
            if *t == Tissue::Nerve {
                assert!(
                    reached.contains(c),
                    "{} nerve at {c:?} is cut off from the brain",
                    PARTS[*p as usize].id
                );
            }
        }
    }

    #[test]
    fn nerve_presence_follows_flag() {
        for p in &PARTS {
            assert_eq!(has(p.id, Tissue::Nerve), p.nerve, "{}", p.id);
        }
        assert!(!PARTS[ix("left-fingers") as usize].nerve);
        assert!(!PARTS[ix("left-foot") as usize].nerve);
    }

    /// Each limb's bone is one face-connected run through its parts:
    /// shoulder to hand bones, hip to foot bones.
    #[test]
    fn bones_cross_joints() {
        let body = body();
        let limbs: [&[&str]; 4] = [
            &["upper-left-arm", "lower-left-arm", "left-hand"],
            &["upper-right-arm", "lower-right-arm", "right-hand"],
            &["left-leg", "left-foot"],
            &["right-leg", "right-foot"],
        ];
        for parts in limbs {
            let mine: Vec<PartIx> = parts.iter().map(|id| ix(id)).collect();
            let bone = |c: &Cell| {
                body.get(c)
                    .is_some_and(|(p, t)| *t == Tissue::Bone && mine.contains(p))
            };
            // some component of the limb's bone reaches every part of it
            let mut seen: BTreeSet<Cell> = BTreeSet::new();
            let mut whole = false;
            for &start in body.keys().filter(|c| body[*c] == (mine[0], Tissue::Bone)) {
                if !seen.insert(start) {
                    continue;
                }
                let mut run = BTreeSet::from([start]);
                let mut queue = VecDeque::from([start]);
                while let Some(c) = queue.pop_front() {
                    for n in around(c) {
                        if bone(&n) && seen.insert(n) {
                            run.insert(n);
                            queue.push_back(n);
                        }
                    }
                }
                whole |= mine.iter().all(|&p| run.iter().any(|c| body[c].0 == p));
            }
            assert!(whole, "no bone runs unbroken through {parts:?}");
        }
    }

    #[test]
    fn no_single_voxel_pits() {
        let body = body();
        let mut empty: BTreeSet<Cell> = BTreeSet::new();
        for &c in body.keys() {
            empty.extend(around(c).into_iter().filter(|n| !body.contains_key(n)));
        }
        for c in empty {
            let walls = around(c).iter().filter(|n| body.contains_key(*n)).count();
            assert!(walls < 5, "a one-voxel pit at {c:?}");
        }
    }

    /// No one-voxel wedge of hips between the legs, which would show when
    /// they swing: midline hips cells never have leg on both sides.
    #[test]
    fn no_hips_wedge_between_the_legs() {
        let body = body();
        let legs = [ix("left-leg"), ix("right-leg")];
        for (&[x, y, z], &(p, _)) in &body {
            if x == 0 && p == ix("hips") {
                let side = |dx: i32| body.get(&[dx, y, z]).is_some_and(|(q, _)| legs.contains(q));
                assert!(!(side(1) && side(-1)), "hips wedge at {:?}", [x, y, z]);
            }
        }
    }

    #[test]
    fn every_part_has_skin_and_most_have_bone() {
        for p in &PARTS {
            assert!(has(p.id, Tissue::Skin), "{} has skin", p.id);
            if !p.id.ends_with("fingers") {
                assert!(has(p.id, Tissue::Bone), "{} has bone", p.id);
            }
        }
    }

    #[test]
    fn organs_are_where_expected() {
        let body = body();
        let only = |tissue: Tissue, parts: &[&str]| {
            for (c, (p, t)) in &body {
                if *t == tissue {
                    assert!(
                        parts.contains(&PARTS[*p as usize].id),
                        "{tissue:?} at {c:?} in {}",
                        PARTS[*p as usize].id
                    );
                }
            }
        };
        only(Tissue::Brain, &["head"]);
        only(Tissue::Heart, &["torso"]);
        only(Tissue::Lung, &["torso"]);
        only(Tissue::Gut, &["torso", "hips"]);
        for organ in [Tissue::Heart, Tissue::Lung, Tissue::Gut] {
            assert!(has("torso", organ), "torso has {organ:?}");
        }
        let brain = count(Tissue::Brain) as f64;
        let least = 50.0 * (25.0 / f64::from(VOXEL_MM)).powi(3) / 2.0;
        assert!(brain >= least, "{brain} brain voxels, want {least}");
    }

    #[test]
    fn ribcage_guards_the_heart() {
        let body = body();
        let cells = |keep: &dyn Fn(PartIx, Tissue) -> bool| -> Vec<Cell> {
            body.iter()
                .filter(|(_, (p, t))| keep(*p, *t))
                .map(|(c, _)| *c)
                .collect()
        };
        let torso = ix("torso");
        let bone = cells(&|p, t| p == torso && t == Tissue::Bone);
        let skin = cells(&|_, t| t == Tissue::Skin);
        let nearest = |c: &Cell, set: &[Cell]| {
            set.iter()
                .map(|s| (0..3).map(|a| i64::from(s[a] - c[a]).pow(2)).sum::<i64>())
                .min()
                .unwrap()
        };
        let heart = cells(&|_, t| t == Tissue::Heart);
        assert!(!heart.is_empty());
        for c in &heart {
            assert!(
                nearest(c, &bone) < nearest(c, &skin),
                "heart at {c:?} is nearer the surface than the ribcage"
            );
        }
    }

    #[test]
    fn fat_only_in_trunk_and_limbs_have_muscle() {
        for p in &PARTS {
            let trunk = p.id == "torso" || p.id == "hips";
            assert_eq!(has(p.id, Tissue::Fat), trunk, "{} fat", p.id);
        }
        for id in [
            "upper-left-arm",
            "lower-left-arm",
            "left-leg",
            "upper-right-arm",
            "lower-right-arm",
            "right-leg",
        ] {
            assert!(has(id, Tissue::Muscle), "{id} has muscle");
        }
        let muscle = count(Tissue::Muscle);
        assert!(muscle >= 800, "{muscle} muscle voxels");
    }

    #[test]
    fn body_size_is_in_range() {
        // 8,000 to 22,000 voxels at 20 mm, scaled with the voxel volume
        let scale = (20.0 / f64::from(VOXEL_MM)).powi(3);
        let total = placed().len() as f64;
        assert!(
            (8000.0 * scale..=22000.0 * scale).contains(&total),
            "{total} voxels at {VOXEL_MM} mm"
        );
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
